// Haushalt: Vorrat (was ist da, was wird knapp) und Fristen (TÜV, Versicherungen, Ausweise …).
import { api, h, state, setTitle, openDialog, confirmDialog, showError, toast, watchChanges, syncRev, fill, ymd, parseYmd, fmtDate } from '../core.js';

const TAB = 'fk:householdTab';
const LOCATIONS = ['Kühlschrank', 'Tiefkühler', 'Vorratsschrank', 'Keller', 'Bad', 'Garage'];
const REPEATS = [['', 'Einmalig'], ['6', 'Alle 6 Monate'], ['12', 'Jährlich'], ['24', 'Alle 2 Jahre'], ['36', 'Alle 3 Jahre'], ['60', 'Alle 5 Jahre'], ['120', 'Alle 10 Jahre']];
const REMIND = [[7, '1 Woche'], [14, '2 Wochen'], [30, '1 Monat'], [60, '2 Monate'], [90, '3 Monate']];
const TEMPLATES = [
  ['🚗 TÜV', 'TÜV / HU', 24, 60], ['🛡️ Kfz-Versicherung', 'Kfz-Versicherung kündigen/prüfen', 12, 60],
  ['🛂 Reisepass', 'Reisepass läuft ab', null, 90], ['🪪 Personalausweis', 'Personalausweis läuft ab', null, 90],
  ['🔥 Heizungswartung', 'Heizungswartung', 12, 30], ['🦷 Zahnarzt-Kontrolle', 'Zahnarzt-Kontrolle', 6, 14],
];

const daysUntil = (d) => Math.round((parseYmd(d) - parseYmd(ymd(new Date()))) / 86400000);
const fmtNum = (n) => (n === null || n === undefined ? '' : String(n).replace('.', ','));
const field = (id, label, input) => h('div', { class: 'field' }, h('label', { for: id }, label), input);

async function addToShoppingList(entries) {
  const lists = (await api('GET', '/api/lists')).lists;
  const list = lists.find((l) => l.id === localStorage.getItem('fk:lastList')) || lists[0];
  if (!list) throw new Error('Lege zuerst eine Einkaufsliste an.');
  await api('POST', `/api/lists/${list.id}/items/bulk`, { items: entries.slice(0, 50) });
  return list.name;
}

export async function householdView(root, [tab]) {
  let mode = tab === 'fristen' || tab === 'vorrat' ? tab : localStorage.getItem(TAB) || 'vorrat';
  let pantry = [];
  let deadlines = [];
  let place = ''; // Filter: Ort

  async function load() {
    const [p, d] = await Promise.all([api('GET', '/api/pantry'), api('GET', '/api/deadlines')]);
    pantry = p.items;
    deadlines = d.deadlines;
  }
  async function mutate(fn) {
    try { await fn(); await syncRev(); await load(); render(); } catch (e) { showError(e); }
  }

  // ---------- Vorrat ----------
  const isLow = (p) => p.minAmount !== null && p.amount <= p.minAmount;
  const expiry = (p) => (p.bestBefore ? daysUntil(p.bestBefore) : null);

  function pantryDialog(p = {}) {
    const isNew = !p.id;
    const placeList = h('datalist', { id: 'places' }, [...new Set([...LOCATIONS, ...pantry.map((x) => x.location).filter(Boolean)])].map((l) => h('option', { value: l })));
    openDialog(isNew ? 'Neu im Vorrat' : p.name, h('div', {},
      field('pn', 'Was?', h('input', { id: 'pn', name: 'name', required: true, maxlength: 100, value: p.name || '', placeholder: 'z. B. Nudeln, Mehl, Spülmaschinentabs' })),
      field('pl', 'Wo?', h('input', { id: 'pl', name: 'location', maxlength: 40, list: 'places', value: p.location ?? place ?? '', placeholder: 'z. B. Keller' })), placeList,
      h('div', { class: 'two' },
        field('pa', 'Menge', h('input', { id: 'pa', name: 'amount', inputmode: 'decimal', required: true, value: fmtNum(p.amount ?? 1) })),
        field('pu', 'Einheit', h('input', { id: 'pu', name: 'unit', maxlength: 20, value: p.unit || '', placeholder: 'Stück, Pck., kg …' }))),
      h('div', { class: 'two' },
        field('pm', 'Knapp ab (optional)', h('input', { id: 'pm', name: 'minAmount', inputmode: 'decimal', value: fmtNum(p.minAmount), placeholder: 'z. B. 1' })),
        field('pb', 'Haltbar bis (optional)', h('input', { id: 'pb', name: 'bestBefore', type: 'date', value: p.bestBefore || '' })))), {
      submitLabel: isNew ? 'Hinzufügen' : 'Speichern',
      extraButtons: isNew ? [] : [h('button', { type: 'button', class: 'danger', onclick: async () => {
        document.getElementById('dialog').close();
        await mutate(() => api('DELETE', '/api/pantry/' + p.id));
      } }, 'Löschen')],
      onSubmit: async (fd) => {
        const body = Object.fromEntries(fd);
        await mutate(() => (isNew ? api('POST', '/api/pantry', body) : api('PATCH', '/api/pantry/' + p.id, body)));
      },
    });
  }

  function pantryRow(p) {
    const ex = expiry(p);
    const amount = `${fmtNum(p.amount)}${p.unit ? ' ' + p.unit : ''}`;
    return h('li', { class: 'pantry' + (p.amount === 0 ? ' empty' : '') },
      h('div', { class: 'grow', role: 'button', tabindex: 0, onclick: () => pantryDialog(p), onkeydown: (e) => e.key === 'Enter' && pantryDialog(p) },
        h('div', { class: 'name' }, p.name),
        h('div', { class: 'small muted' }, [p.location, p.bestBefore ? `haltbar bis ${fmtDate(p.bestBefore, { day: 'numeric', month: 'numeric', year: '2-digit' })}` : null].filter(Boolean).join(' · ')),
        h('div', { class: 'badges' },
          isLow(p) ? h('span', { class: 'badge low' }, p.amount === 0 ? 'leer' : 'knapp') : null,
          ex !== null && ex < 0 ? h('span', { class: 'badge exp' }, 'abgelaufen') : null,
          ex !== null && ex >= 0 && ex <= 7 ? h('span', { class: 'badge exp' }, ex === 0 ? 'läuft heute ab' : `läuft in ${ex} T. ab`) : null)),
      h('div', { class: 'stepper' },
        h('button', { type: 'button', class: 'icon', 'aria-label': `${p.name} eins weniger`, disabled: p.amount <= 0, onclick: () => mutate(() => api('PATCH', '/api/pantry/' + p.id, { delta: -1 })) }, '−'),
        h('span', { class: 'amount', 'aria-label': `Menge ${amount}` }, amount),
        h('button', { type: 'button', class: 'icon', 'aria-label': `${p.name} eins mehr`, onclick: () => mutate(() => api('PATCH', '/api/pantry/' + p.id, { delta: 1 })) }, '+'),
        h('button', { type: 'button', class: 'icon ghost', 'aria-label': `${p.name} auf die Einkaufsliste`, title: 'Auf die Einkaufsliste', onclick: async () => {
          try { toast(`Auf „${await addToShoppingList([{ name: p.name, quantity: '' }])}“ gesetzt`); } catch (e) { showError(e); }
        } }, '🛒')));
  }

  function renderPantry() {
    const places = [...new Set(pantry.map((p) => p.location).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'de'));
    if (place && !places.includes(place)) place = '';
    const shown = pantry.filter((p) => !place || p.location === place);
    const low = pantry.filter(isLow);
    const groups = new Map();
    for (const p of shown) {
      const k = p.location || 'Ohne Ort';
      if (!groups.has(k)) groups.set(k, []);
      groups.get(k).push(p);
    }
    return [
      places.length > 1 ? h('div', { class: 'chips' },
        h('button', { 'aria-pressed': String(!place), onclick: () => { place = ''; render(); } }, 'Alle'),
        places.map((l) => h('button', { 'aria-pressed': String(place === l), onclick: () => { place = l; render(); } }, l))) : null,
      low.length ? h('div', { class: 'card row' },
        h('div', { class: 'grow' }, h('strong', {}, `${low.length} ${low.length === 1 ? 'Sache ist' : 'Sachen sind'} knapp`),
          h('div', { class: 'small muted' }, low.map((p) => p.name).join(', '))),
        h('button', { class: 'primary', onclick: async () => {
          try { toast(`Auf „${await addToShoppingList(low.map((p) => ({ name: p.name, quantity: '' })))}“ gesetzt`); } catch (e) { showError(e); }
        } }, '🛒 Alle auf die Liste')) : null,
      shown.length ? [...groups.entries()].map(([k, items]) => h('section', { class: 'card' }, h('h2', {}, k), h('ul', { class: 'list' }, items.map(pantryRow))))
        : h('div', { class: 'card empty' }, 'Noch nichts im Vorrat. Tippe auf ＋, um z. B. Nudeln im Keller einzutragen.'),
    ];
  }

  // ---------- Fristen ----------
  function deadlineDialog(d = {}) {
    const isNew = !d.id;
    const title = h('input', { id: 'dt', name: 'title', required: true, maxlength: 100, value: d.title || '' });
    const rep = h('select', { id: 'dr', name: 'repeatMonths' }, REPEATS.map(([v, l]) => h('option', { value: v, selected: String(d.repeatMonths || '') === v }, l)));
    const rem = h('select', { id: 'dm', name: 'remindDays' }, REMIND.map(([v, l]) => h('option', { value: v, selected: (d.remindDays ?? 30) === v }, l)));
    const templates = isNew ? h('div', { class: 'chips wrap' }, TEMPLATES.map(([label, t, months, remind]) => h('button', { type: 'button', onclick: () => {
      title.value = t; rep.value = months ? String(months) : ''; rem.value = String(remind);
    } }, label))) : null;
    openDialog(isNew ? 'Neue Frist' : 'Frist bearbeiten', h('div', {},
      templates,
      field('dt', 'Was?', title),
      field('dd', 'Fällig am', h('input', { id: 'dd', name: 'dueDate', type: 'date', required: true, value: d.dueDate || '' })),
      h('div', { class: 'two' }, field('dr', 'Wiederholung', rep), field('dm', 'Vorwarnung', rem)),
      field('dp', 'Für wen? (optional)', h('select', { id: 'dp', name: 'memberId' }, h('option', { value: '' }, '–'),
        state.members.map((m) => h('option', { value: m.id, selected: d.memberId === m.id }, m.name)))),
      field('dn', 'Notizen', h('textarea', { id: 'dn', name: 'notes', maxlength: 500 }, d.notes || ''))), {
      submitLabel: isNew ? 'Hinzufügen' : 'Speichern',
      extraButtons: isNew ? [] : [h('button', { type: 'button', class: 'danger', onclick: async () => {
        document.getElementById('dialog').close();
        await mutate(() => api('DELETE', '/api/deadlines/' + d.id));
      } }, 'Löschen')],
      onSubmit: async (fd) => {
        const body = Object.fromEntries(fd);
        body.repeatMonths = body.repeatMonths ? Number(body.repeatMonths) : null;
        body.remindDays = Number(body.remindDays);
        body.memberId = body.memberId || null;
        await mutate(() => (isNew ? api('POST', '/api/deadlines', body) : api('PATCH', '/api/deadlines/' + d.id, body)));
      },
    });
  }

  function deadlineRow(d) {
    const n = daysUntil(d.dueDate);
    const status = n < 0 ? 'overdue' : n <= d.remindDays ? 'soon' : 'later';
    const when = n < 0 ? `überfällig seit ${-n} ${-n === 1 ? 'Tag' : 'Tagen'}` : n === 0 ? 'heute fällig' : n === 1 ? 'morgen fällig' : `in ${n} Tagen`;
    const member = state.members.find((m) => m.id === d.memberId);
    const repeat = REPEATS.find(([v]) => v === String(d.repeatMonths || ''))?.[1] || `alle ${d.repeatMonths} Monate`;
    return h('li', { class: 'deadline ' + status },
      h('div', { class: 'grow', role: 'button', tabindex: 0, onclick: () => deadlineDialog(d), onkeydown: (e) => e.key === 'Enter' && deadlineDialog(d) },
        h('div', { class: 'name' }, d.title),
        h('div', { class: 'small' }, fmtDate(d.dueDate, { weekday: 'short', day: 'numeric', month: 'long', year: 'numeric' }), ' · ', h('strong', {}, when)),
        h('div', { class: 'small muted' }, [d.repeatMonths ? repeat : 'einmalig', member?.name].filter(Boolean).join(' · ')),
        d.notes ? h('div', { class: 'small muted' }, d.notes) : null),
      h('button', { type: 'button', class: 'small', onclick: async () => {
        const msg = d.repeatMonths ? `Die Frist rückt dann um ${repeat.toLowerCase().replace('alle ', '')} weiter.` : 'Die Frist wird dann entfernt.';
        if (!(await confirmDialog(`„${d.title}“ erledigt?`, msg, 'Erledigt'))) return;
        await mutate(async () => {
          const r = await api('POST', `/api/deadlines/${d.id}/done`);
          toast(r.next ? `Nächste Frist: ${fmtDate(r.next, { day: 'numeric', month: 'long', year: 'numeric' })}` : 'Erledigt');
        });
      } }, '✓ Erledigt'));
  }

  function renderDeadlines() {
    const due = deadlines.filter((d) => daysUntil(d.dueDate) <= d.remindDays);
    const later = deadlines.filter((d) => daysUntil(d.dueDate) > d.remindDays);
    if (!deadlines.length) return [h('div', { class: 'card empty' }, 'Noch keine Fristen. Tippe auf ＋, z. B. für TÜV, Reisepass oder Versicherungen.')];
    return [
      due.length ? h('section', { class: 'card' }, h('h2', {}, `Bald fällig (${due.length})`), h('ul', { class: 'list' }, due.map(deadlineRow))) : null,
      later.length ? h('section', { class: 'card' }, h('h2', {}, 'Später'), h('ul', { class: 'list' }, later.map(deadlineRow))) : null,
      h('p', { class: 'small muted center' }, 'Fristen stehen auch im Kalender am Fälligkeitstag.'),
    ];
  }

  function render() {
    setTitle('Haushalt');
    const dueCount = deadlines.filter((d) => daysUntil(d.dueDate) <= d.remindDays).length;
    const lowCount = pantry.filter(isLow).length;
    const seg = h('div', { class: 'seg', role: 'tablist' },
      [['vorrat', 'Vorrat', lowCount], ['fristen', 'Fristen', dueCount]].map(([k, l, n]) => h('button', {
        'aria-pressed': String(mode === k), onclick: () => { mode = k; localStorage.setItem(TAB, k); render(); },
      }, l, n ? h('span', { class: 'count' }, n) : null)));
    fill(root, seg, ...(mode === 'vorrat' ? renderPantry() : renderDeadlines()),
      h('button', { class: 'fab', 'aria-label': mode === 'vorrat' ? 'Neu im Vorrat' : 'Neue Frist', onclick: () => (mode === 'vorrat' ? pantryDialog() : deadlineDialog()) }, '+'));
  }

  await load();
  render();
  watchChanges(async () => { await load(); if (root.isConnected && !document.getElementById('dialog').open) render(); }, root);
}
