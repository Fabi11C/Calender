import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startWorker, startMockServer, Client, makeFamily } from './helpers.mjs';

const berlin = (offsetDays = 0) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Berlin' })
  .format(new Date(Date.now() + offsetDays * 86400000));

// Felder wie in der echten Antwort von /api/v1/products (gekürzt).
const product = (i, name, brand, price, from, until, extra = {}) => ({
  product_id: `aldi_sued_${i}_${from}`, base_product_id: `aldi_sued_${i}`, name, brand, ean: null,
  price, original_price: null, quantity: '250 g', unit: 'kg', unit_price: price * 4,
  product_url: `https://www.aldi-sued.de/produkt/${i}`, image_url: `https://bilder.example/aldi/${i}.jpg`,
  retailer: 'aldi_sued', unified_category: 'zuivel-eieren', promotion_status: 'active',
  valid_from: from, valid_until: until, valid_until_estimated: true, currency: 'EUR', ...extra,
});

let mock;
const calls = [];
let failNext = false;
const PRODUCTS = [];
for (let i = 0; i < 130; i++) PRODUCTS.push(product(1000 + i, `Artikel ${i}`, 'MARKE', 1 + i / 100, berlin(-2), berlin(3), { unified_category: 'overig' }));
PRODUCTS.push(product(1, 'Meersalzbutter 250 g', 'PRESIDENT', 2.49, berlin(-1), berlin(2)));
PRODUCTS.push(product(2, 'Frische Vollmilch 1 l', 'MILSANI', 0.99, berlin(3), berlin(8), { unified_category: 'zuivel-eieren' }));
PRODUCTS.push(product(3, 'Alte Milch', 'X', 0.5, berlin(-10), berlin(-1))); // abgelaufen
// Andere Märkte: je zwei Angebote, nur mit Schlüssel (wie bei PrijsProfeet)
const OTHER = {
  aldi_nord: [product(10, 'Nordsee-Butter', 'N', 1.99, berlin(-1), berlin(3), { product_id: 'an_1', image_url: 'http://unsicher.example/x.jpg' })],
  netto_de: [product(11, 'Netto Butter', 'N', 1.89, berlin(-1), berlin(3), { product_id: 'nd_1', original_price: 2.49 })],
  denns: [product(12, 'Bio-Butter', 'D', 3.49, berlin(-1), berlin(3), { product_id: 'dn_1', savings_percentage: 15 })],
};

before(async () => {
  mock = await startMockServer((req, res) => {
    const url = new URL(req.url, 'http://x');
    calls.push({ path: url.pathname, query: Object.fromEntries(url.searchParams), key: req.headers['x-api-key'] || null });
    if (failNext) {
      res.writeHead(503).end('{}');
      return;
    }
    const size = Number(url.searchParams.get('page_size'));
    const page = Number(url.searchParams.get('page'));
    const retailer = url.searchParams.get('retailer');
    if (retailer !== 'aldi_sued' && !req.headers['x-api-key']) {
      res.writeHead(401, { 'content-type': 'application/json' }).end('{"error":"API key required"}');
      return;
    }
    const list = retailer === 'aldi_sued' ? PRODUCTS : OTHER[retailer] || [];
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ total: list.length, page, page_size: size, products: list.slice((page - 1) * size, page * size) }));
  });
});
after(() => mock?.close());

test('Täglicher Abruf (Cron): alle Seiten, Schlüssel bleibt auf dem Server, nur einmal pro Tag', async () => {
  const w = await startWorker({ vars: { OFFERS_API_BASE: mock.url + '/api/v1', PRIJSPROFEET_API_KEY: 'pp_test_geheim' } });
  try {
    calls.length = 0;
    const r = await fetch(w.base + '/cdn-cgi/handler/scheduled?cron=30+3+*+*+*');
    assert.equal(r.status, 200);
    await new Promise((res) => setTimeout(res, 1500));
    const aldi = calls.filter((c) => c.query.retailer === 'aldi_sued');
    assert.deepEqual(aldi.map((c) => c.query.page), ['1', '2'], 'Aldi Süd: zwei Seiten à 100');
    assert.deepEqual(calls.filter((c) => c.query.retailer !== 'aldi_sued').map((c) => c.query.retailer).sort(), ['aldi_nord', 'denns', 'netto_de']);
    assert.equal(calls.length, 5);
    assert.ok(calls.every((c) => c.path === '/api/v1/products' && c.key === 'pp_test_geheim'));

    const a = await makeFamily(w.base);
    const { data } = await a.get('/api/offers?retailer=aldi_sued');
    assert.equal(data.total, 132, 'abgelaufenes Angebot wird nicht gezeigt');
    assert.ok(data.offers.every((o) => o.retailer === 'aldi_sued'));
    assert.deepEqual(data.sources.map((x) => [x.id, x.available, x.fresh]), [
      ['aldi_sued', true, true], ['aldi_nord', true, true], ['netto_de', true, true], ['denns', true, true]]);
    // Bilder: nur https-Links, Rabatt aus Feld oder Streichpreis
    const all = (await a.get('/api/offers?q=butter')).data.offers;
    const byRetailer = Object.fromEntries(all.map((o) => [o.retailer, o]));
    const by_ = byRetailer;
    assert.equal(by_.aldi_sued.imageUrl, 'https://bilder.example/aldi/1.jpg');
    assert.equal(by_.aldi_nord.imageUrl, null, 'http-Bilder werden verworfen');
    assert.equal(by_.netto_de.savingsPercentage, 24);
    assert.equal(by_.denns.savingsPercentage, 15);
    assert.equal(by_.denns.retailerName, "denn's Biomarkt");
    assert.equal(data.sources[0].name, 'Aldi Süd');
    assert.equal(data.sources[0].fresh, true);
    assert.equal(data.sources[0].sample, false);
    assert.equal(data.sources[0].attribution.url, 'https://www.prijsprofeet.de');
    assert.ok(!JSON.stringify(data).includes('pp_test_geheim'), 'Schlüssel erscheint nie in Antworten');
    assert.ok(!JSON.stringify(data).includes('image_url'));

    // Zweiter Cron am selben Tag und Seitenaufrufe lösen keinen weiteren Abruf aus.
    await fetch(w.base + '/cdn-cgi/handler/scheduled?cron=30+3+*+*+*');
    await a.get('/api/offers');
    await new Promise((res) => setTimeout(res, 800));
    assert.equal(calls.length, 5);

    // Suche, Kategorie
    const s = (await a.get('/api/offers?q=butter&retailer=aldi_sued')).data;
    assert.deepEqual(s.offers.map((o) => [o.name, o.price, o.brand]), [['Meersalzbutter 250 g', 2.49, 'PRESIDENT']]);
    assert.equal(s.offers[0].validUntilEstimated, true);
    assert.equal(s.offers[0].active, true);
    assert.equal((await a.get('/api/offers?q=VOLLMILCH')).data.offers[0].active, false, 'beginnt erst in 3 Tagen');
    assert.equal((await a.get('/api/offers?category=zuivel-eieren&retailer=aldi_sued')).data.total, 2);
    assert.ok(s.categories.some((c) => c.name === 'Milchprodukte & Eier'));

    // Abgleich mit der Einkaufsliste
    const list = (await a.get('/api/lists')).data.lists[0].id;
    await a.post(`/api/lists/${list}/items`, { name: 'Butter', quantity: '2' });
    await a.post(`/api/lists/${list}/items`, { name: 'Milch' });
    const brot = (await a.post(`/api/lists/${list}/items`, { name: 'Brot' })).data;
    // Ohne Auswahl: günstigstes Angebot aller Märkte zuerst
    const allMarkets = (await a.get(`/api/lists/${list}/items`)).data.items.find((i) => i.name === 'Butter');
    assert.equal(allMarkets.offers[0].retailer, 'netto_de');
    assert.equal(allMarkets.offers.length, 3);
    // Mit gewählten Märkten nur deren Angebote
    const items = (await a.get(`/api/lists/${list}/items?markets=aldi_sued`)).data.items;
    const by = Object.fromEntries(items.map((i) => [i.name, i]));
    assert.deepEqual(by.Butter.offers.map((o) => o.retailer), ['aldi_sued']);
    assert.equal(by.Butter.offers[0].imageUrl, 'https://bilder.example/aldi/1.jpg');
    assert.equal(by.Butter.offers[0].name, 'Meersalzbutter 250 g');
    assert.equal(by.Butter.offers[0].retailerName, 'Aldi Süd');
    assert.equal(by.Milch.offers[0].name, 'Frische Vollmilch 1 l');
    assert.equal(by.Brot.offers, undefined);
    // Abgehakte Artikel brauchen keinen Hinweis
    await a.patch('/api/items/' + by.Butter.id, { checked: true });
    assert.equal((await a.get(`/api/lists/${list}/items`)).data.items.find((i) => i.name === 'Butter').offers, undefined);
    assert.ok(brot.id);

    // Ohne Anmeldung keine Angebote (kein offener Datenfeed)
    assert.equal((await new Client(w.base).get('/api/offers')).status, 401);
  } finally {
    w.stop();
  }
});

test('Ausfall der Quelle: Fehler wird gemeldet, App läuft weiter, Wiederholung frühestens nach 1 h', async () => {
  const w = await startWorker({ vars: { OFFERS_API_BASE: mock.url + '/api/v1' } });
  try {
    calls.length = 0;
    failNext = true;
    const a = await makeFamily(w.base);
    const r = await a.get('/api/offers');
    assert.equal(r.status, 200);
    assert.equal(r.data.total, 0);
    assert.match(r.data.sources[0].error, /HTTP 503/);
    assert.equal(r.data.sources[0].fresh, false);
    assert.equal(calls.length, 1, 'ohne Schlüssel wird nur Aldi Süd abgefragt');
    assert.equal(calls[0].key, null, 'ohne Secret wird kein Schlüssel gesendet');
    assert.deepEqual(r.data.sources.map((x) => [x.id, x.needsKey]), [['aldi_sued', false], ['aldi_nord', true], ['netto_de', true], ['denns', true]]);
    failNext = false;
    await a.get('/api/offers');
    assert.equal(calls.length, 1, 'kein sofortiger neuer Versuch');
    // Einkaufsliste funktioniert ohne Angebote
    const list = (await a.get('/api/lists')).data.lists[0].id;
    await a.post(`/api/lists/${list}/items`, { name: 'Butter' });
    assert.equal((await a.get(`/api/lists/${list}/items`)).status, 200);
  } finally {
    failNext = false;
    w.stop();
  }
});

test('Beispieldaten-Modus ist klar gekennzeichnet und ruft nichts ab', async () => {
  const w = await startWorker({ vars: { OFFERS_SOURCE: 'beispiel', OFFERS_API_BASE: mock.url + '/api/v1' } });
  try {
    calls.length = 0;
    const a = await makeFamily(w.base);
    const { data } = await a.get('/api/offers');
    assert.equal(calls.length, 0);
    assert.ok(data.total > 5);
    assert.ok(data.offers.every((o) => o.sample === true));
    assert.equal(data.sources[0].sample, true);
  } finally {
    w.stop();
  }
});
