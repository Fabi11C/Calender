// Kalender: Monats- und Listenansicht, Termine anlegen/bearbeiten/löschen, Wiederholungen.
import { api, h, state, setTitle, openDialog, closeDialog, showError, watchChanges, syncRev, ymd, parseYmd, fill } from '../core.js';

const MODE = 'fk:calMode';
const NO_COLOR = '#8a94a6';
const REPEATS = [
  ['', 'Keine'],
  ['daily:1', 'Täglich'],
  ['weekly:1', 'Wöchentlich'],
  ['weekly:2', 'Alle 2 Wochen'],
  ['monthly:1', 'Monatlich'],
  ['yearly:1', 'Jährlich'],
];

const addDays = (s, n) => { const d = parseYmd(s); d.setDate(d.getDate() + n); return ymd(d); };
const memberById = (id) => state.members.find((m) => m.id === id);
const colorsOf = (ev) => {
  const cols = ev.memberIds.map((id) => memberById(id)?.color).filter(Boolean);
  return cols.length ? cols : [NO_COLOR];
};
const barStyle = (cols) => cols.length === 1 ? cols[0]
  : `linear-gradient(${cols.map((c, i) => `${c} ${(i / cols.length) * 100}% ${((i + 1) / cols.length) * 100}%`).join(', ')})`;

function timeLabel(ev, day) {
  if (ev.allDay) return ev.startDate === ev.endDate ? 'ganztägig' : `bis ${parseYmd(ev.endDate).toLocaleDateString('de-DE', { day: 'numeric', month: 'short' })}`;
  if (day && day !== ev.startDate) return day === ev.endDate ? `bis ${ev.endTime}` : 'ganztägig';
  return ev.endTime && ev.endTime !== ev.startTime ? `${ev.startTime}–${ev.endTime}` : ev.startTime;
}

function dayHeading(day) {
  const today = ymd(new Date());
  const label = parseYmd(day).toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long' });
  if (day === today) return `Heute · ${label}`;
  if (day === addDays(today, 1)) return `Morgen · ${label}`;
  return label;
}

export async function calendarView(root) {
  const today = ymd(new Date());
  let mode = localStorage.getItem(MODE) || 'monat';
  let cursor = parseYmd(today.slice(0, 8) + '01');
  let selected = today;
  let listDays = 60;
  let filter = null; // Mitglied-ID oder null für alle
  let events = [];
  let range = null;

  function currentRange() {
    if (mode === 'monat') {
      const first = new Date(cursor);
      const offset = (first.getDay() + 6) % 7; // Montag = 0
      const start = ymd(new Date(first.getFullYear(), first.getMonth(), 1 - offset));
      return { from: start, to: addDays(start, 41) };
    }
    return { from: today, to: addDays(today, listDays - 1) };
  }

  async function load() {
    range = currentRange();
    events = (await api('GET', `/api/events?from=${range.from}&to=${range.to}`)).events;
  }

  const visible = () => filter ? events.filter((e) => e.memberIds.includes(filter) || e.memberIds.length === 0) : events;

  function eventsOn(day) {
    return visible().filter((e) => e.startDate <= day && e.endDate >= day);
  }

  function eventCard(ev, day) {
    return h('button', { class: 'event', type: 'button', onclick: () => editEvent(ev) },
      h('span', { class: 'bar', style: { background: barStyle(colorsOf(ev)) } }),
      h('span', { class: 'time' }, timeLabel(ev, day)),
      h('span', { class: 'grow' },
        h('div', { class: 'title' }, ev.title, ev.recurring ? h('span', { class: 'muted', title: 'wiederkehrend' }, ' ↻') : null),
        ev.memberIds.length ? h('div', { class: 'who' }, ev.memberIds.map(memberById).filter(Boolean).map((m) =>
          h('span', { class: 'pill' }, h('span', { class: 'dot', style: { background: m.color } }), m.name))) : null,
        ev.notes ? h('div', { class: 'small muted' }, ev.notes.length > 80 ? ev.notes.slice(0, 80) + '…' : ev.notes) : null));
  }

  function renderMonth() {
    const month = cursor.getMonth();
    const grid = h('div', { class: 'month', role: 'grid' },
      ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'].map((d) => h('div', { class: 'wd' }, d)));
    for (let i = 0; i < 42; i++) {
      const day = addDays(range.from, i);
      const evs = eventsOn(day);
      const cls = ['day', parseYmd(day).getMonth() !== month && 'other', day === today && 'today', day === selected && 'selected'].filter(Boolean).join(' ');
      const label = parseYmd(day).toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long' }) + (evs.length ? `, ${evs.length} Termin${evs.length > 1 ? 'e' : ''}` : '');
      grid.append(h('button', { class: cls, type: 'button', 'aria-label': label, onclick: () => { selected = day; render(); } },
        h('span', { class: 'num' }, parseYmd(day).getDate()),
        h('span', { class: 'evs' },
          evs.slice(0, 3).map((e) => h('span', { class: 'ev', style: { background: colorsOf(e)[0] } }, e.allDay ? e.title : `${e.startTime} ${e.title}`)),
          evs.length > 3 ? h('span', { class: 'more' }, `+${evs.length - 3}`) : null)));
    }
    const dayEvents = eventsOn(selected);
    return [
      h('div', { class: 'cal-head' },
        h('button', { class: 'icon', 'aria-label': 'Voriger Monat', onclick: () => moveMonth(-1) }, '‹'),
        h('h2', {}, cursor.toLocaleDateString('de-DE', { month: 'long', year: 'numeric' })),
        h('button', { class: 'icon', 'aria-label': 'Nächster Monat', onclick: () => moveMonth(1) }, '›')),
      grid,
      h('div', { class: 'agenda' },
        h('h3', { class: selected === today ? 'today' : '' }, dayHeading(selected)),
        dayEvents.length ? dayEvents.map((e) => eventCard(e, selected)) : h('p', { class: 'muted small' }, 'Keine Termine.')),
    ];
  }

  function renderList() {
    const evs = visible();
    const groups = new Map();
    for (const e of evs) {
      // Mehrtägige Termine, die vor heute begonnen haben, unter „heute“ einsortieren.
      const day = e.startDate < range.from ? range.from : e.startDate;
      if (!groups.has(day)) groups.set(day, []);
      groups.get(day).push(e);
    }
    const days = [...groups.keys()].sort();
    return [
      h('div', { class: 'agenda' },
        days.length ? days.map((d) => [h('h3', { class: d === today ? 'today' : '' }, dayHeading(d)), groups.get(d).map((e) => eventCard(e, d))])
          : h('p', { class: 'empty' }, `Keine Termine in den nächsten ${listDays} Tagen.`)),
      listDays < 360 ? h('button', { class: 'full', onclick: async () => { listDays += 60; await reload(); } }, 'Weitere Termine anzeigen') : null,
    ];
  }

  async function moveMonth(n) {
    cursor = new Date(cursor.getFullYear(), cursor.getMonth() + n, 1);
    selected = ymd(cursor.getMonth() === parseYmd(today).getMonth() && cursor.getFullYear() === parseYmd(today).getFullYear() ? parseYmd(today) : cursor);
    await reload();
  }

  function render() {
    setTitle('Kalender', [h('button', { class: 'ghost small', onclick: async () => {
      cursor = parseYmd(today.slice(0, 8) + '01'); selected = today; await reload();
    } }, 'Heute')]);
    const seg = h('div', { class: 'seg', role: 'tablist' },
      [['monat', 'Monat'], ['liste', 'Liste']].map(([k, l]) => h('button', { 'aria-pressed': String(mode === k), onclick: async () => {
        mode = k; localStorage.setItem(MODE, k); await reload();
      } }, l)));
    const people = state.members.length > 1 ? h('div', { class: 'chips' },
      h('button', { 'aria-pressed': String(!filter), onclick: () => { filter = null; render(); } }, 'Alle'),
      state.members.map((m) => h('button', { 'aria-pressed': String(filter === m.id), onclick: () => { filter = m.id; render(); } },
        h('span', { class: 'dot', style: { background: m.color } }), m.name))) : null;
    fill(root, seg, people, ...(mode === 'monat' ? renderMonth() : renderList()),
      h('button', { class: 'fab', 'aria-label': 'Neuer Termin', onclick: () => newEvent(mode === 'monat' ? selected : today) }, '+'));
  }

  async function reload() {
    await load();
    render();
  }

  // ---------- Termin-Dialog ----------
  function eventForm(init) {
    const title = h('input', { id: 'et', name: 'title', required: true, maxlength: 100, value: init.title || '', placeholder: 'z. B. Zahnarzt' });
    const allDay = h('input', { type: 'checkbox', name: 'allDay', checked: !!init.allDay });
    const sd = h('input', { type: 'date', name: 'startDate', required: true, value: init.startDate, 'aria-label': 'Beginn Datum' });
    const st = h('input', { type: 'time', name: 'startTime', value: init.startTime || '09:00', 'aria-label': 'Beginn Uhrzeit' });
    const ed = h('input', { type: 'date', name: 'endDate', required: true, value: init.endDate || init.startDate, 'aria-label': 'Ende Datum' });
    const et = h('input', { type: 'time', name: 'endTime', value: init.endTime || '10:00', 'aria-label': 'Ende Uhrzeit' });
    const repeatKey = init.repeat ? `${init.repeat.freq}:${init.repeat.interval}` : '';
    const rep = h('select', { name: 'repeat', id: 'er' }, REPEATS.map(([v, l]) => h('option', { value: v, selected: v === repeatKey }, l)));
    if (repeatKey && !REPEATS.some(([v]) => v === repeatKey)) rep.append(h('option', { value: repeatKey, selected: true }, `Alle ${init.repeat.interval} (${init.repeat.freq})`));
    const until = h('input', { type: 'date', name: 'until', id: 'eu', value: init.repeat?.until || '' });
    const untilField = h('div', { class: 'field' }, h('label', { for: 'eu' }, 'Wiederholen bis (leer = für immer)'), until);
    const notes = h('textarea', { name: 'notes', id: 'en', maxlength: 1000 }, init.notes || '');
    const people = h('div', { class: 'members-pick' }, state.members.map((m) => h('label', {},
      h('input', { type: 'checkbox', name: 'memberIds', value: m.id, checked: (init.memberIds || []).includes(m.id) }),
      h('span', { class: 'dot', style: { background: m.color } }), m.name)));

    const sync = () => {
      st.hidden = et.hidden = allDay.checked;
      untilField.hidden = !rep.value;
    };
    allDay.addEventListener('change', sync);
    rep.addEventListener('change', sync);
    let lastStart = sd.value;
    sd.addEventListener('change', () => {
      // Ende mitverschieben, damit die Dauer gleich bleibt.
      if (sd.value && lastStart && ed.value) {
        const diff = (parseYmd(sd.value) - parseYmd(lastStart)) / 86400000;
        ed.value = addDays(ed.value, Math.round(diff));
      }
      if (ed.value < sd.value) ed.value = sd.value;
      lastStart = sd.value;
    });
    let lastTime = st.value;
    st.addEventListener('change', () => {
      const toMin = (t) => +t.slice(0, 2) * 60 + +t.slice(3);
      if (st.value && lastTime && et.value) {
        let end = toMin(et.value) + toMin(st.value) - toMin(lastTime);
        end = Math.min(Math.max(end, 0), 23 * 60 + 59);
        et.value = `${String(Math.floor(end / 60)).padStart(2, '0')}:${String(end % 60).padStart(2, '0')}`;
      }
      lastTime = st.value;
    });
    sync();

    return h('div', {},
      h('div', { class: 'field' }, h('label', { for: 'et' }, 'Titel'), title),
      h('div', { class: 'field' }, h('label', { class: 'inline-check' }, allDay, 'Ganztägig')),
      h('div', { class: 'field' }, h('label', {}, 'Beginn'), h('div', { class: 'two' }, sd, st)),
      h('div', { class: 'field' }, h('label', {}, 'Ende'), h('div', { class: 'two' }, ed, et)),
      h('div', { class: 'field' }, h('label', { for: 'er' }, 'Wiederholung'), rep),
      untilField,
      state.members.length ? h('div', { class: 'field' }, h('label', {}, 'Für wen?'), people) : null,
      h('div', { class: 'field' }, h('label', { for: 'en' }, 'Notizen'), notes));
  }

  function bodyFrom(fd) {
    const allDay = fd.get('allDay') === 'on';
    const [freq, interval] = (fd.get('repeat') || '').split(':');
    return {
      title: fd.get('title'),
      allDay,
      startDate: fd.get('startDate'),
      endDate: fd.get('endDate'),
      startTime: allDay ? null : fd.get('startTime'),
      endTime: allDay ? null : fd.get('endTime'),
      repeat: freq ? { freq, interval: Number(interval), until: fd.get('until') || null } : null,
      memberIds: fd.getAll('memberIds'),
      notes: fd.get('notes'),
    };
  }

  // Fragt bei Serien, welche Termine betroffen sind. Liefert 'this' | 'following' | 'all' | null.
  function askScope(verb) {
    return new Promise((resolve) => {
      const dlg = document.getElementById('dialog');
      const pick = (v) => () => resolve(v);
      fill(dlg, h('form', { method: 'dialog' },
        h('h2', {}, `Wiederkehrenden Termin ${verb}`),
        h('div', { class: 'stack' },
          h('button', { type: 'button', class: 'full', onclick: pick('this') }, 'Nur diesen Termin'),
          h('button', { type: 'button', class: 'full', onclick: pick('following') }, 'Diesen und alle folgenden'),
          h('button', { type: 'button', class: 'full', onclick: pick('all') }, 'Alle Termine der Serie'),
          h('button', { type: 'button', class: 'full ghost', onclick: pick(null) }, 'Abbrechen'))));
      if (!dlg.open) dlg.showModal();
    });
  }

  async function afterChange() {
    closeDialog();
    await syncRev();
    await reload();
  }

  function newEvent(day) {
    openDialog('Neuer Termin', eventForm({ startDate: day, memberIds: [] }), {
      onSubmit: async (fd) => {
        await api('POST', '/api/events', bodyFrom(fd));
        await afterChange();
      },
    });
  }

  async function editEvent(occ) {
    let series;
    try { series = await api('GET', '/api/events/' + occ.eventId); } catch (e) { return showError(e); }
    const init = { ...series, startDate: occ.startDate, endDate: occ.endDate };
    const q = (scope) => `/api/events/${occ.eventId}?scope=${scope}&occurrence=${occ.occurrence}`;
    const del = h('button', { type: 'button', class: 'danger', onclick: async () => {
      try {
        const scope = occ.recurring ? await askScope('löschen') : 'all';
        if (!scope) return closeDialog();
        await api('DELETE', q(scope));
        await afterChange();
      } catch (e) { showError(e); }
    } }, 'Löschen');
    openDialog('Termin bearbeiten', eventForm(init), {
      extraButtons: [del],
      onSubmit: async (fd) => {
        const body = bodyFrom(fd);
        const scope = occ.recurring ? await askScope('ändern') : 'all';
        if (!scope) return true;
        if (scope === 'this') body.repeat = null;
        await api('PUT', q(scope), body);
        await afterChange();
      },
    });
  }

  await reload();
  watchChanges(reload, root);
}
