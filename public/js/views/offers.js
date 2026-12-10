// Angebote: durchsuchbar, mit Preis und Gültigkeit; Artikel lassen sich auf die Einkaufsliste setzen.
import { api, h, setTitle, euro, fmtDate, toast, showError, fill } from '../core.js';

const LAST_LIST = 'fk:lastList';

function validity(o) {
  const until = `${o.validUntilEstimated ? 'voraussichtlich ' : ''}bis ${fmtDate(o.validUntil)}`;
  return o.active ? until : `ab ${fmtDate(o.validFrom)}, ${until}`;
}

function sourceLine(s) {
  if (s.sample) return h('div', { class: 'banner warn' }, h('strong', {}, 'BEISPIELDATEN: '), 'Das sind keine echten Angebote, sondern Beispiele zum Ausprobieren.');
  if (!s.fresh) {
    return h('div', { class: 'banner warn' }, `${s.name}: Die Angebote konnten gerade nicht aktualisiert werden. Bitte später noch einmal schauen.`);
  }
  const t = new Date(s.lastUpdate);
  const day = t.toDateString() === new Date().toDateString() ? 'heute' : t.toLocaleDateString('de-DE', { weekday: 'short', day: 'numeric', month: 'short' });
  return h('p', { class: 'small muted' }, `${s.name} · ${s.count} Angebote · Stand ${day}, ${t.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })} Uhr`);
}

export async function offersView(root) {
  setTitle('Angebote');
  let q = '';
  let category = '';
  let data = null;
  let timer;

  const search = h('input', { type: 'search', placeholder: 'Angebote durchsuchen …', 'aria-label': 'Angebote durchsuchen', autocomplete: 'off', enterkeyhint: 'search' });
  search.addEventListener('input', () => {
    clearTimeout(timer);
    timer = setTimeout(() => { q = search.value.trim(); load(); }, 300);
  });
  const catsEl = h('div', { class: 'chips' });
  const statusEl = h('div', {});
  const resultsEl = h('div', {}, h('p', { class: 'loading' }, 'Angebote werden geladen …'));
  const attribution = h('p', { class: 'source' },
    'Angebote über ', h('a', { href: 'https://www.prijsprofeet.de', target: '_blank', rel: 'noopener' }, 'PrijsProfeet'), '. ',
    'Preise ohne Gewähr, bitte im Markt prüfen. PrijsProfeet und diese App stehen in keiner Verbindung zu Aldi Süd.');
  fill(root, h('div', { class: 'card' }, search), catsEl, statusEl, resultsEl, attribution);

  async function addToList(o) {
    try {
      const lists = (await api('GET', '/api/lists')).lists;
      const list = lists.find((l) => l.id === localStorage.getItem(LAST_LIST)) || lists[0];
      if (!list) return toast('Lege zuerst eine Einkaufsliste an.');
      const name = o.brand && !/^BEISPIEL$/.test(o.brand) ? `${o.name} (${o.brand})` : o.name;
      await api('POST', `/api/lists/${list.id}/items`, { name: name.slice(0, 100), quantity: '' });
      toast(`Auf „${list.name}“ gesetzt`);
    } catch (e) { showError(e); }
  }

  function offerCard(o) {
    return h('li', { class: 'offer' },
      h('div', { class: 'grow' },
        h('div', { style: { fontWeight: 600 } }, o.name),
        h('div', { class: 'small muted' }, [o.brand, o.quantity, o.unitPrice ? `${euro(o.unitPrice)}/${o.unit}` : null].filter(Boolean).join(' · ')),
        h('div', { class: 'small' }, validity(o), o.sample ? ' · BEISPIEL' : ''),
        o.productUrl ? h('a', { class: 'small', href: o.productUrl, target: '_blank', rel: 'noopener' }, 'Beim Händler ansehen') : null),
      h('div', { style: { textAlign: 'right' } },
        h('div', { class: 'price' }, euro(o.price)),
        o.originalPrice ? h('div', { class: 'old' }, euro(o.originalPrice)) : null,
        h('button', { class: 'icon', 'aria-label': `${o.name} auf die Einkaufsliste`, title: 'Auf die Einkaufsliste', onclick: () => addToList(o) }, '🛒')));
  }

  function render() {
    fill(catsEl,
      h('button', { 'aria-pressed': String(!category), onclick: () => { category = ''; load(); } }, 'Alle'),
      data.categories.map((c) => h('button', { 'aria-pressed': String(category === c.id), onclick: () => { category = c.id; load(); } }, c.name)));
    fill(statusEl, data.sources.map(sourceLine));
    const now = data.offers.filter((o) => o.active);
    const soon = data.offers.filter((o) => !o.active);
    if (!data.offers.length) {
      return fill(resultsEl, h('p', { class: 'empty' }, q || category ? 'Keine passenden Angebote gefunden.' : 'Zurzeit keine Angebote verfügbar.'));
    }
    fill(resultsEl,
      now.length ? h('section', { class: 'card' }, h('h2', {}, `Jetzt im Angebot (${now.length})`), h('ul', { class: 'list' }, now.map(offerCard))) : null,
      soon.length ? h('section', { class: 'card' }, h('h2', {}, `Demnächst (${soon.length})`), h('ul', { class: 'list' }, soon.map(offerCard))) : null,
      data.total > data.offers.length ? h('p', { class: 'small muted center' }, `Es werden die ersten ${data.offers.length} von ${data.total} angezeigt. Grenze die Suche ein.`) : null);
  }

  let seq = 0;
  async function load() {
    const my = ++seq;
    try {
      const params = new URLSearchParams();
      if (q) params.set('q', q);
      if (category) params.set('category', category);
      const d = await api('GET', '/api/offers?' + params);
      if (my !== seq) return; // eine neuere Suche ist schon unterwegs
      data = d;
      render();
    } catch (e) {
      fill(resultsEl, h('p', { class: 'empty' }, e.message));
    }
  }
  await load();
}
