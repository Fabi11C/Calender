// Angebote: Markt wählen, durchsuchen, Karten mit Produktbild, Detailansicht, auf die Einkaufsliste setzen.
import { api, h, setTitle, euro, fmtDate, toast, showError, fill, openDialog, closeDialog } from '../core.js';
import { getMarkets, setMarkets, getMarket, setMarket } from '../markets.js';

const LAST_LIST = 'fk:lastList';

const CATEGORY_ICON = {
  'zuivel-eieren': '🥛', kaas: '🧀', 'groente-fruit': '🥦', vlees: '🥩', vis: '🐟', 'brood-bakkerij': '🥖',
  ontbijt: '🥣', 'pasta-rijst-wereldkeuken': '🍝', 'soepen-conserven-sauzen': '🥫', 'snoep-koek-chips': '🍫',
  diepvries: '🧊', 'koffie-thee': '☕', frisdrank: '🧃', bier: '🍺', wijn: '🍷', 'sterke-drank': '🥃',
  drogisterij: '🧴', huisdier: '🐾', baby: '🍼', huishouden: '🧽',
};

function validity(o) {
  const until = `${o.validUntilEstimated ? 'voraussichtlich ' : ''}bis ${fmtDate(o.validUntil)}`;
  return o.active ? until : `ab ${fmtDate(o.validFrom)}, ${until}`;
}

// Produktbild der Kette (lazy geladen); fehlt es oder lädt es nicht, ein Symbol der Kategorie.
export function productImage(o, cls = 'pimg') {
  const placeholder = () => h('div', { class: cls + ' placeholder', 'aria-hidden': 'true' }, CATEGORY_ICON[o.category] || '🏷️');
  if (!o.imageUrl) return placeholder();
  const img = h('img', { class: cls, src: o.imageUrl, alt: '', loading: 'lazy', decoding: 'async', referrerpolicy: 'no-referrer' });
  img.addEventListener('error', () => img.replaceWith(placeholder()), { once: true });
  return img;
}

async function addToList(o) {
  try {
    const lists = (await api('GET', '/api/lists')).lists;
    const list = lists.find((l) => l.id === localStorage.getItem(LAST_LIST)) || lists[0];
    if (!list) return toast('Lege zuerst eine Einkaufsliste an.');
    const name = o.brand && o.brand !== 'BEISPIEL' ? `${o.name} (${o.brand})` : o.name;
    await api('POST', `/api/lists/${list.id}/items`, { name: name.slice(0, 100), quantity: '' });
    toast(`Auf „${list.name}“ gesetzt`);
  } catch (e) { showError(e); }
}

function priceBlock(o) {
  return h('div', { class: 'prices' },
    h('span', { class: 'price' }, euro(o.price)),
    o.originalPrice && o.originalPrice > o.price ? h('span', { class: 'old' }, euro(o.originalPrice)) : null);
}

export function showDetail(o) {
  openDialog(o.name, h('div', { class: 'stack offer-detail' },
    productImage(o, 'pimg large'),
    h('div', { class: 'row' }, priceBlock(o), o.savingsPercentage ? h('span', { class: 'badge-sale' }, `−${Math.round(o.savingsPercentage)} %`) : null),
    h('div', { class: 'small muted' }, [o.brand, o.quantity, o.unitPrice ? `${euro(o.unitPrice)}/${o.unit}` : null].filter(Boolean).join(' · ')),
    h('div', {}, `${o.retailerName} · ${validity(o)}`),
    h('div', { class: 'small muted' }, o.categoryName),
    o.sample ? h('p', { class: 'banner warn' }, 'BEISPIELDATEN – kein echtes Angebot.') : null,
    o.productUrl ? h('a', { href: o.productUrl, target: '_blank', rel: 'noopener noreferrer' }, `Beim Händler ansehen ↗`) : null,
    h('button', { type: 'button', class: 'primary full', onclick: async () => { await addToList(o); closeDialog(); } }, '🛒 Auf die Einkaufsliste'),
    h('p', { class: 'source' }, 'Angebot über ', h('a', { href: 'https://www.prijsprofeet.de', target: '_blank', rel: 'noopener' }, 'PrijsProfeet'),
      '. Preise ohne Gewähr. Bild: ', o.retailerName, '.')));
}

function offerCard(o) {
  return h('li', { class: 'ocard' },
    h('button', { type: 'button', class: 'ocard-main', onclick: () => showDetail(o), 'aria-label': `${o.name}, ${euro(o.price)}` },
      h('div', { class: 'ocard-img' },
        productImage(o),
        o.savingsPercentage ? h('span', { class: 'badge-sale' }, `−${Math.round(o.savingsPercentage)} %`) : null,
        !o.active ? h('span', { class: 'badge-soon' }, `ab ${fmtDate(o.validFrom, { weekday: 'short', day: 'numeric', month: 'numeric' })}`) : null),
      priceBlock(o),
      h('div', { class: 'ocard-name' }, o.name),
      h('div', { class: 'small muted ocard-meta' }, [o.brand, o.quantity].filter(Boolean).join(' · ')),
      h('div', { class: 'small muted' }, o.validUntilEstimated ? `ca. bis ${fmtDate(o.validUntil, { weekday: 'short', day: 'numeric', month: 'numeric' })}` : `bis ${fmtDate(o.validUntil, { weekday: 'short', day: 'numeric', month: 'numeric' })}`)),
    h('button', { type: 'button', class: 'icon ocard-add', 'aria-label': `${o.name} auf die Einkaufsliste`, title: 'Auf die Einkaufsliste', onclick: () => addToList(o) }, '🛒'));
}

function sourceLine(s) {
  if (s.needsKey) {
    return h('div', { class: 'card stack' },
      h('h2', {}, `${s.name}: Schlüssel nötig`),
      h('p', { class: 'small' }, `PrijsProfeet liefert die Angebote von ${s.name} nur mit einem kostenlosen Schlüssel. Wie du ihn bekommst und einträgst, steht in der Anleitung (Schritt 5). Danach erscheinen die Angebote ab dem nächsten Tag automatisch.`),
      s.note ? h('p', { class: 'small muted' }, s.note) : null);
  }
  if (s.sample) return h('div', { class: 'banner warn' }, h('strong', {}, 'BEISPIELDATEN: '), 'Das sind keine echten Angebote, sondern Beispiele zum Ausprobieren.');
  if (!s.fresh) return h('div', { class: 'banner warn' }, `${s.name}: Die Angebote konnten gerade nicht aktualisiert werden. Bitte später noch einmal schauen.`);
  const t = new Date(s.lastUpdate);
  const day = t.toDateString() === new Date().toDateString() ? 'heute' : t.toLocaleDateString('de-DE', { weekday: 'short', day: 'numeric', month: 'short' });
  return h('p', { class: 'small muted' }, `${s.count} Angebote · Stand ${day}, ${t.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })} Uhr`, s.note ? ` · ${s.note}` : '');
}

export async function offersView(root) {
  setTitle('Angebote');
  let market = getMarket();
  let q = '';
  let category = '';
  let data = null;
  let timer;

  const marketsEl = h('div', { class: 'chips markets', role: 'tablist', 'aria-label': 'Markt' });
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
    'Preise ohne Gewähr, bitte im Markt prüfen. Produktbilder von den jeweiligen Märkten. PrijsProfeet und diese App stehen in keiner Verbindung zu den Supermärkten.');
  const searchCard = h('div', { class: 'card' }, search);
  fill(root, marketsEl, statusEl, searchCard, catsEl, resultsEl, attribution);

  function chooseMarkets() {
    const chosen = new Set(getMarkets());
    openDialog('Meine Märkte', h('div', { class: 'stack' },
      h('p', { class: 'small muted' }, 'Welche Märkte willst du sehen? Nur diese erscheinen oben und als Hinweis in der Einkaufsliste. Die Auswahl gilt für dieses Gerät.'),
      data.sources.map((s) => h('label', { class: 'inline-check market-choice' },
        h('input', { type: 'checkbox', name: 'm', value: s.id, checked: chosen.has(s.id) }),
        h('span', {}, h('strong', {}, s.name), s.needsKey ? h('span', { class: 'small muted' }, ' (Schlüssel nötig)') : null,
          s.note ? h('div', { class: 'small muted' }, s.note) : null)))), {
      submitLabel: 'Übernehmen',
      onSubmit: async (fd) => {
        const list = fd.getAll('m');
        if (!list.length) { toast('Bitte mindestens einen Markt wählen'); return false; }
        setMarkets(list);
        if (!list.includes(market)) { market = list[0]; setMarket(market); category = ''; }
        await load();
      },
    });
  }

  function render() {
    const names = Object.fromEntries(data.sources.map((s) => [s.id, s.name]));
    fill(marketsEl,
      getMarkets().filter((m) => names[m]).map((m) => h('button', {
        role: 'tab', 'aria-pressed': String(m === market),
        onclick: () => { market = m; setMarket(m); category = ''; load(); },
      }, names[m])),
      h('button', { class: 'chip-settings', onclick: chooseMarkets, 'aria-label': 'Märkte auswählen' }, '⚙︎ Märkte'));
    const src = data.sources.find((s) => s.id === market);
    fill(statusEl, src ? sourceLine(src) : null);
    searchCard.hidden = catsEl.hidden = !!src?.needsKey;
    if (src?.needsKey) return fill(resultsEl);

    fill(catsEl,
      h('button', { 'aria-pressed': String(!category), onclick: () => { category = ''; load(); } }, 'Alle'),
      data.categories.map((c) => h('button', { 'aria-pressed': String(category === c.id), onclick: () => { category = c.id; load(); } },
        `${CATEGORY_ICON[c.id] || '🏷️'} ${c.name}`)));
    if (!data.offers.length) {
      return fill(resultsEl, h('p', { class: 'empty' }, q || category ? 'Keine passenden Angebote gefunden.' : 'Zurzeit keine Angebote verfügbar.'));
    }
    const now = data.offers.filter((o) => o.active);
    const soon = data.offers.filter((o) => !o.active);
    fill(resultsEl,
      now.length ? h('section', {}, h('h2', { class: 'section-title' }, `Jetzt im Angebot (${now.length})`), h('ul', { class: 'offer-grid' }, now.map(offerCard))) : null,
      soon.length ? h('section', {}, h('h2', { class: 'section-title' }, `Demnächst (${soon.length})`), h('ul', { class: 'offer-grid' }, soon.map(offerCard))) : null,
      data.total > data.offers.length ? h('p', { class: 'small muted center' }, `Es werden die ersten ${data.offers.length} von ${data.total} angezeigt. Grenze die Suche ein.`) : null);
  }

  let seq = 0;
  async function load() {
    const my = ++seq;
    try {
      const params = new URLSearchParams({ retailer: market });
      if (q) params.set('q', q);
      if (category) params.set('category', category);
      const d = await api('GET', '/api/offers?' + params);
      if (my !== seq) return; // eine neuere Anfrage ist schon unterwegs
      data = d;
      render();
    } catch (e) {
      fill(resultsEl, h('p', { class: 'empty' }, e.message));
    }
  }
  await load();
}
