// Einkaufslisten: mehrere Listen, Artikel mit Menge, abhaken; Live-Aktualisierung alle 3 s.
import { api, h, setTitle, openDialog, confirmDialog, showError, watchChanges, syncRev, euro, fmtDate, fill } from '../core.js';
import { getMarkets } from '../markets.js';
import { productImage, showDetail } from './offers.js';
import { parseItems, parseItem, itemKey } from '../parse.js';
import { isNetworkError, saveCache, readCache, outbox, enqueue, flush, applyPending, newClientId, dropPendingAdd } from '../offline.js';

const LAST = 'fk:lastList';

export async function listsView(root, [listId]) {
  let lists = [];
  let current = null;
  let items = [];          // angezeigte Artikel (Server-Stand + wartende Änderungen)
  let serverItems = [];    // zuletzt vom Server geladener Stand
  let suggestions = [];
  let offline = false;     // letzte Verbindung fehlgeschlagen

  // Holt Daten vom Server; ohne Netz den zuletzt gespeicherten Stand.
  async function fetchCached(path, key, pick) {
    try {
      const value = pick(await api('GET', path));
      saveCache(key, value);
      offline = false;
      return value;
    } catch (e) {
      if (!isNetworkError(e)) throw e;
      offline = true;
      const cached = readCache(key);
      if (cached === null) throw e;
      return cached;
    }
  }

  async function loadLists() {
    lists = await fetchCached('/api/lists', 'lists', (d) => d.lists);
    const wanted = listId || localStorage.getItem(LAST);
    current = lists.find((l) => l.id === wanted) || lists[0] || null;
    // Nur die sichtbare Ansicht merkt sich die Liste (eine verlassene könnte sonst noch nachträglich schreiben).
    if (current && root.isConnected) localStorage.setItem(LAST, current.id);
  }
  async function loadItems() {
    serverItems = current
      ? await fetchCached(`/api/lists/${current.id}/items?markets=${encodeURIComponent(getMarkets().join(','))}`, 'items:' + current.id, (d) => d.items)
      : [];
    items = current ? applyPending(current.id, serverItems) : [];
  }

  async function loadSuggestions() {
    try { suggestions = await fetchCached('/api/items/suggestions', 'suggestions', (d) => d.suggestions); } catch { suggestions = []; }
  }

  // Änderung an Artikeln: sofort anzeigen, in die Warteschlange legen, übertragen sobald möglich.
  async function change(op) {
    enqueue(op);
    items = applyPending(current.id, serverItems);
    render();
    await sync();
  }

  let syncing = false;
  async function sync() {
    if (syncing) return;
    syncing = true;
    try {
      const ok = await flush();
      if (ok) {
        await syncRev();
        await Promise.all([loadLists().then(loadItems), loadSuggestions()]);
      } else {
        offline = true;
      }
    } catch (e) {
      if (!isNetworkError(e)) showError(e);
    } finally {
      syncing = false;
    }
    if (root.isConnected && !document.getElementById('dialog').open) render();
  }

  async function mutate(fn) {
    try {
      await fn();
      await syncRev();
      await Promise.all([loadLists().then(loadItems), loadSuggestions()]);
      render();
    } catch (e) { showError(e); await refresh(); }
  }

  const newList = () => openDialog('Neue Liste', h('div', { class: 'field' },
    h('label', { for: 'ln' }, 'Name'), h('input', { id: 'ln', name: 'name', required: true, maxlength: 60, placeholder: 'z. B. Drogerie, Wochenende' })), {
    submitLabel: 'Anlegen',
    onSubmit: async (fd) => {
      const l = await api('POST', '/api/lists', { name: fd.get('name') });
      listId = l.id;
      await mutate(async () => {});
    },
  });

  const listMenu = () => openDialog('Liste bearbeiten', h('div', {},
    h('div', { class: 'field' }, h('label', { for: 'lr' }, 'Name'), h('input', { id: 'lr', name: 'name', required: true, maxlength: 60, value: current.name })),
    h('div', { class: 'field' }, h('button', { type: 'button', class: 'full', onclick: () => manageSuggestions() }, 'Vorschläge verwalten'))), {
    onSubmit: async (fd) => mutate(() => api('PATCH', `/api/lists/${current.id}`, { name: fd.get('name') })),
    extraButtons: [h('button', { type: 'button', class: 'danger', onclick: async () => {
      if (!(await confirmDialog(`„${current.name}“ löschen?`, 'Die Liste und alle Artikel darin werden gelöscht.'))) return;
      listId = null;
      localStorage.removeItem(LAST);
      await mutate(() => api('DELETE', `/api/lists/${current.id}`));
    } }, 'Löschen')],
  });

  const editItem = (it) => openDialog('Artikel bearbeiten', h('div', {},
    h('div', { class: 'field' }, h('label', { for: 'in' }, 'Artikel'), h('input', { id: 'in', name: 'name', value: it.name, required: true, maxlength: 100 })),
    h('div', { class: 'field' }, h('label', { for: 'iq' }, 'Menge'), h('input', { id: 'iq', name: 'quantity', value: it.quantity, maxlength: 30, placeholder: 'z. B. 2 oder 500 g' }))), {
    onSubmit: async (fd) => { change({ type: 'patch', itemId: it.id, body: { name: fd.get('name'), quantity: fd.get('quantity') } }); },
    extraButtons: [h('button', { type: 'button', class: 'danger', onclick: async () => {
      document.getElementById('dialog').close();
      if (it.id.startsWith('tmp-')) {
        dropPendingAdd(it.clientId);
        items = applyPending(current.id, serverItems);
        return render();
      }
      await change({ type: 'delete', itemId: it.id });
    } }, 'Löschen')],
  });

  function dealInfo(it) {
    if (!it.offers?.length) return null;
    // Tippen auf den Hinweis öffnet das Angebot (nicht den Artikel-Dialog).
    return it.offers.map((o) => h('span', { class: 'deal', role: 'button', tabindex: 0,
      onclick: (e) => { e.stopPropagation(); showDetail(o); },
      onkeydown: (e) => { if (e.key === 'Enter') { e.stopPropagation(); showDetail(o); } } },
      productImage(o, 'pimg thumb'),
      h('span', {}, h('strong', {}, o.retailerName), ': ', o.name, o.brand ? ` (${o.brand})` : '', ' für ', h('strong', {}, euro(o.price)),
        ` · ${o.validFrom > today() ? 'ab ' + fmtDate(o.validFrom) + ', ' : ''}${o.validUntilEstimated ? 'voraussichtlich ' : ''}bis ${fmtDate(o.validUntil)}`,
        o.sample ? ' · BEISPIELDATEN' : '')));
  }

  function itemRow(it) {
    const cb = h('input', { type: 'checkbox', checked: it.checked, 'aria-label': `${it.name} abhaken` });
    cb.addEventListener('change', () => {
      it.checked = cb.checked;
      li.classList.toggle('checked', it.checked);
      change({ type: 'patch', itemId: it.id, body: { checked: cb.checked } });
    });
    const li = h('li', { class: 'item' + (it.checked ? ' checked' : '') + (it.pending ? ' pending' : '') },
      cb,
      h('div', { class: 'grow', role: 'button', tabindex: 0, onclick: () => editItem(it), onkeydown: (e) => e.key === 'Enter' && editItem(it) },
        h('div', { class: 'row' }, h('span', { class: 'name grow' }, it.name), it.quantity ? h('span', { class: 'qty' }, it.quantity) : null),
        it.checked ? null : dealInfo(it)),
    );
    return li;
  }

  // Das Eingabefeld bleibt bestehen; neu gezeichnet werden nur Listen-Reiter und Artikel.
  const chipsEl = h('div', { class: 'chips', role: 'tablist' });
  const statusEl = h('div', {});
  const itemsEl = h('div', {});
  const nameIn = h('input', { name: 'name', placeholder: 'Milch, 2 Butter, …', required: true, maxlength: 500, autocomplete: 'off', enterkeyhint: 'done', 'aria-label': 'Artikel' });
  const qtyIn = h('input', { name: 'quantity', placeholder: 'Menge', maxlength: 30, autocomplete: 'off', 'aria-label': 'Menge' });
  const form = h('form', { class: 'additem' }, nameIn, qtyIn, h('button', { type: 'submit', class: 'primary', 'aria-label': 'Hinzufügen' }, '＋'));
  const suggestEl = h('div', { class: 'suggest', 'aria-label': 'Vorschläge' });
  const formCard = h('div', { class: 'card' }, form, suggestEl);

  // Mehrere Artikel auf einmal: „Milch, 2 Butter, Brot“ → drei Einträge mit Mengen.
  async function addItems(parsed) {
    if (!parsed.length || !current) return;
    const withIds = parsed.map((p) => ({ ...p, clientId: newClientId() }));
    if (withIds.length === 1) await change({ type: 'add', listId: current.id, ...withIds[0] });
    else await change({ type: 'bulk', listId: current.id, items: withIds });
  }

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const parsed = parseItems(nameIn.value);
    if (!parsed.length || !current) return;
    if (parsed.length === 1 && qtyIn.value.trim()) parsed[0].quantity = qtyIn.value.trim();
    nameIn.value = qtyIn.value = '';
    nameIn.focus();
    renderSuggestions();
    await addItems(parsed);
  });

  // Vorschläge: beim Tippen passende frühere Artikel, bei leerem Feld die häufigsten.
  function renderSuggestions() {
    const openKeys = new Set(items.filter((i) => !i.checked).map((i) => itemKey(i.name)));
    const segments = nameIn.value.split(/[;\n]+|(?<!\d),|,(?!\d)/);
    const lastSegment = segments[segments.length - 1];
    const typed = lastSegment.trim() ? parseItem(lastSegment) : null;
    const term = typed ? itemKey(typed.name) : '';
    const candidates = suggestions.filter((sg) => !openKeys.has(sg.key) && sg.key !== term);
    let shown;
    if (!term) {
      const now = Date.now();
      shown = candidates
        .map((sg) => ({ sg, score: sg.uses / (1 + (now - sg.lastUsed) / (30 * 86400000)) }))
        .sort((x, y) => y.score - x.score).slice(0, 8).map((x) => x.sg);
    } else {
      const starts = candidates.filter((sg) => sg.key.startsWith(term));
      const contains = candidates.filter((sg) => !sg.key.startsWith(term) && sg.key.includes(term));
      shown = [...starts, ...contains].slice(0, 6);
    }
    if (!shown.length) return fill(suggestEl);
    const pick = (sg) => async () => {
      // Der getippte Teil wird durch den Vorschlag ersetzt; eine getippte Menge bleibt erhalten.
      const quantity = typed?.quantity || '';
      nameIn.value = segments.slice(0, -1).join(', ');
      if (nameIn.value) nameIn.value += ', ';
      renderSuggestions();
      await addItems([{ name: sg.name, quantity }]);
    };
    fill(suggestEl,
      h('span', { class: 'small muted' }, term ? 'Vorschläge:' : 'Häufig:'),
      shown.map((sg) => h('button', {
        type: 'button', class: 'sg', 'aria-label': `${sg.name} hinzufügen`,
        onpointerdown: (e) => e.preventDefault(), // Tastatur bleibt offen
        onclick: pick(sg),
      }, '＋ ', sg.name)));
  }
  nameIn.addEventListener('input', renderSuggestions);

  function manageSuggestions() {
    const listEl = h('ul', { class: 'list' });
    const draw = () => fill(listEl, suggestions.length ? suggestions.map((sg) => h('li', {},
      h('span', { class: 'grow' }, sg.name, sg.quantity ? h('span', { class: 'muted small' }, ` · ${sg.quantity}`) : null),
      h('span', { class: 'small muted' }, `${sg.uses}×`),
      h('button', { type: 'button', class: 'icon ghost', 'aria-label': `${sg.name} aus den Vorschlägen entfernen`, onclick: async () => {
        try {
          await api('DELETE', '/api/items/suggestions/' + encodeURIComponent(sg.key));
          suggestions = suggestions.filter((x) => x.key !== sg.key);
          draw();
          renderSuggestions();
        } catch (e) { showError(e); }
      } }, '✕'))) : h('p', { class: 'muted' }, 'Noch keine Vorschläge.'));
    draw();
    openDialog('Vorschläge verwalten', h('div', {},
      h('p', { class: 'small muted' }, 'Die App merkt sich, was ihr eintragt. Entferne Tippfehler oder Dinge, die ihr nicht mehr braucht.'),
      listEl));
  }

  function render() {
    setTitle('Einkauf', current ? [h('button', { class: 'icon ghost', 'aria-label': 'Liste bearbeiten', onclick: listMenu }, '⋯')] : []);
    fill(chipsEl,
      lists.map((l) => h('button', {
        'aria-pressed': String(l.id === current?.id),
        onclick: () => { location.hash = '#/einkauf/' + l.id; },
      }, l.name, l.open ? ` (${l.open})` : '')),
      h('button', { onclick: newList, 'aria-label': 'Neue Liste' }, '＋ Liste'));
    const pending = outbox().length;
    fill(statusEl, offline || pending
      ? h('div', { class: 'banner ' + (offline ? 'warn' : ''), role: 'status' },
        offline ? '📴 Keine Verbindung. ' : '⏳ ',
        pending ? `${pending} ${pending === 1 ? 'Änderung wartet' : 'Änderungen warten'} auf Übertragung.` : 'Du siehst den zuletzt geladenen Stand.',
        offline ? ' Sobald wieder Netz da ist, wird alles abgeglichen.' : '')
      : null);
    if (!root.contains(chipsEl)) fill(root, statusEl, chipsEl, formCard, itemsEl);
    formCard.hidden = !current;
    renderSuggestions();
    if (!current) return fill(itemsEl, h('p', { class: 'empty' }, 'Noch keine Liste. Lege eine an.'));

    const open = items.filter((i) => !i.checked);
    const done = items.filter((i) => i.checked);
    const hasDeals = open.some((i) => i.offers?.length);
    fill(itemsEl,
      h('div', { class: 'card' },
        open.length ? h('ul', { class: 'list' }, open.map(itemRow)) : h('p', { class: 'empty' }, items.length ? 'Alles erledigt! 🎉' : 'Die Liste ist leer.')),
      done.length ? h('div', { class: 'card' },
        h('div', { class: 'row' }, h('h2', { class: 'grow' }, `Erledigt (${done.length})`),
          h('button', { class: 'small', onclick: () => change({ type: 'clearChecked', listId: current.id }) }, 'Entfernen')),
        h('ul', { class: 'list' }, done.map(itemRow))) : null,
      hasDeals ? h('p', { class: 'source' }, 'Angebote über ', h('a', { href: 'https://www.prijsprofeet.de', target: '_blank', rel: 'noopener' }, 'PrijsProfeet'),
        '. Preise ohne Gewähr, bitte im Markt prüfen.') : null,
    );
  }

  async function refresh() {
    if (outbox().length) return sync();
    await Promise.all([loadLists().then(loadItems), loadSuggestions()]);
    // Verlassene Ansicht oder offener Dialog: nicht neu zeichnen.
    if (!root.isConnected || document.getElementById('dialog').open) return;
    render();
  }

  await Promise.all([loadLists().then(loadItems), loadSuggestions()]);
  render();
  watchChanges(refresh, root);
  // Ohne Netz: alle 5 s und beim Wiederverbinden erneut übertragen.
  const retry = setInterval(() => { if (outbox().length || offline) sync(); }, 5000);
  const onOnline = () => sync();
  window.addEventListener('online', onOnline);
  if (outbox().length) sync();
  return { cleanup: () => { clearInterval(retry); window.removeEventListener('online', onOnline); } };
}

function today() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
