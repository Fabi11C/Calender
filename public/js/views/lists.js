// Einkaufslisten: mehrere Listen, Artikel mit Menge, abhaken; Live-Aktualisierung alle 3 s.
import { api, h, setTitle, openDialog, confirmDialog, showError, watchChanges, syncRev, euro, fmtDate, fill } from '../core.js';

const LAST = 'fk:lastList';

export async function listsView(root, [listId]) {
  let lists = [];
  let current = null;
  let items = [];

  async function loadLists() {
    lists = (await api('GET', '/api/lists')).lists;
    const wanted = listId || localStorage.getItem(LAST);
    current = lists.find((l) => l.id === wanted) || lists[0] || null;
    if (current) localStorage.setItem(LAST, current.id);
  }
  async function loadItems() {
    items = current ? (await api('GET', `/api/lists/${current.id}/items`)).items : [];
  }

  async function mutate(fn) {
    try {
      await fn();
      await syncRev();
      await loadLists();
      await loadItems();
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

  const listMenu = () => openDialog('Liste bearbeiten', h('div', { class: 'field' },
    h('label', { for: 'lr' }, 'Name'), h('input', { id: 'lr', name: 'name', required: true, maxlength: 60, value: current.name })), {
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
    onSubmit: async (fd) => mutate(() => api('PATCH', '/api/items/' + it.id, { name: fd.get('name'), quantity: fd.get('quantity') })),
    extraButtons: [h('button', { type: 'button', class: 'danger', onclick: async () => {
      document.getElementById('dialog').close();
      await mutate(() => api('DELETE', '/api/items/' + it.id));
    } }, 'Löschen')],
  });

  function dealInfo(it) {
    if (!it.offers?.length) return null;
    return it.offers.map((o) => h('span', { class: 'deal' },
      '🏷️ ', h('strong', {}, o.retailerName), ': ', o.name, o.brand ? ` (${o.brand})` : '', ' für ', h('strong', {}, euro(o.price)),
      ` · ${o.validFrom > today() ? 'ab ' + fmtDate(o.validFrom) + ', ' : ''}${o.validUntilEstimated ? 'voraussichtlich ' : ''}bis ${fmtDate(o.validUntil)}`,
      o.sample ? ' · BEISPIELDATEN' : ''));
  }

  function itemRow(it) {
    const cb = h('input', { type: 'checkbox', checked: it.checked, 'aria-label': `${it.name} abhaken` });
    cb.addEventListener('change', () => {
      it.checked = cb.checked;
      li.classList.toggle('checked', it.checked);
      mutate(() => api('PATCH', '/api/items/' + it.id, { checked: cb.checked }));
    });
    const li = h('li', { class: 'item' + (it.checked ? ' checked' : '') },
      cb,
      h('div', { class: 'grow', role: 'button', tabindex: 0, onclick: () => editItem(it), onkeydown: (e) => e.key === 'Enter' && editItem(it) },
        h('div', { class: 'row' }, h('span', { class: 'name grow' }, it.name), it.quantity ? h('span', { class: 'qty' }, it.quantity) : null),
        it.checked ? null : dealInfo(it)),
    );
    return li;
  }

  function render() {
    setTitle('Einkauf', current ? [h('button', { class: 'icon ghost', 'aria-label': 'Liste bearbeiten', onclick: listMenu }, '⋯')] : []);
    const chips = h('div', { class: 'chips', role: 'tablist' },
      lists.map((l) => h('button', {
        'aria-pressed': String(l.id === current?.id),
        onclick: () => { location.hash = '#/einkauf/' + l.id; },
      }, l.name, l.open ? ` (${l.open})` : '')),
      h('button', { onclick: newList, 'aria-label': 'Neue Liste' }, '＋ Liste'));

    if (!current) {
      return fill(root, chips, h('p', { class: 'empty' }, 'Noch keine Liste. Lege eine an.'));
    }
    const name = h('input', { name: 'name', placeholder: 'Artikel hinzufügen …', required: true, maxlength: 100, autocomplete: 'off', enterkeyhint: 'done', 'aria-label': 'Artikel' });
    const qty = h('input', { name: 'quantity', placeholder: 'Menge', maxlength: 30, autocomplete: 'off', 'aria-label': 'Menge' });
    const form = h('form', { class: 'additem' }, name, qty, h('button', { type: 'submit', class: 'primary', 'aria-label': 'Hinzufügen' }, '＋'));
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (!name.value.trim()) return;
      const body = { name: name.value, quantity: qty.value };
      name.value = qty.value = '';
      name.focus();
      await mutate(() => api('POST', `/api/lists/${current.id}/items`, body));
    });

    const open = items.filter((i) => !i.checked);
    const done = items.filter((i) => i.checked);
    const hasDeals = open.some((i) => i.offers?.length);
    fill(root,
      chips,
      h('div', { class: 'card' }, form),
      h('div', { class: 'card' },
        open.length ? h('ul', { class: 'list' }, open.map(itemRow)) : h('p', { class: 'empty' }, items.length ? 'Alles erledigt! 🎉' : 'Die Liste ist leer.')),
      done.length ? h('div', { class: 'card' },
        h('div', { class: 'row' }, h('h2', { class: 'grow' }, `Erledigt (${done.length})`),
          h('button', { class: 'small', onclick: () => mutate(() => api('POST', `/api/lists/${current.id}/clear-checked`)) }, 'Entfernen')),
        h('ul', { class: 'list' }, done.map(itemRow))) : null,
      hasDeals ? h('p', { class: 'source' }, 'Angebote über ', h('a', { href: 'https://www.prijsprofeet.de', target: '_blank', rel: 'noopener' }, 'PrijsProfeet'),
        '. Preise ohne Gewähr, bitte im Markt prüfen.') : null,
    );
  }

  async function refresh() {
    await loadLists();
    await loadItems();
    // Während jemand tippt oder ein Dialog offen ist, nicht neu zeichnen.
    const active = document.activeElement;
    if (document.getElementById('dialog').open || (active && root.contains(active) && active.tagName === 'INPUT' && active.type !== 'checkbox' && active.value)) return;
    render();
  }

  await loadLists();
  await loadItems();
  render();
  watchChanges(refresh);
}

function today() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
