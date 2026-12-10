import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startWorker, startMockServer, Client, makeFamily } from './helpers.mjs';

const berlin = (offsetDays = 0) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Berlin' })
  .format(new Date(Date.now() + offsetDays * 86400000));

// Felder wie in der echten Antwort von /api/v1/products (gekürzt).
const product = (i, name, brand, price, from, until, extra = {}) => ({
  product_id: `aldi_sued_${i}_${from}`, base_product_id: `aldi_sued_${i}`, name, brand, ean: null,
  price, original_price: null, quantity: '250 g', unit: 'kg', unit_price: price * 4,
  product_url: `https://www.aldi-sued.de/produkt/${i}`, image_url: 'https://example.invalid/x.jpg',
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
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ total: PRODUCTS.length, page, page_size: size, products: PRODUCTS.slice((page - 1) * size, page * size) }));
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
    assert.equal(calls.length, 2, 'zwei Seiten à 100');
    assert.deepEqual(calls.map((c) => c.query.page), ['1', '2']);
    assert.ok(calls.every((c) => c.path === '/api/v1/products' && c.query.retailer === 'aldi_sued' && c.key === 'pp_test_geheim'));

    const a = await makeFamily(w.base);
    const { data } = await a.get('/api/offers');
    assert.equal(data.total, 132, 'abgelaufenes Angebot wird nicht gezeigt');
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
    assert.equal(calls.length, 2);

    // Suche, Kategorie
    const s = (await a.get('/api/offers?q=butter')).data;
    assert.deepEqual(s.offers.map((o) => [o.name, o.price, o.brand]), [['Meersalzbutter 250 g', 2.49, 'PRESIDENT']]);
    assert.equal(s.offers[0].validUntilEstimated, true);
    assert.equal(s.offers[0].active, true);
    assert.equal((await a.get('/api/offers?q=VOLLMILCH')).data.offers[0].active, false, 'beginnt erst in 3 Tagen');
    assert.equal((await a.get('/api/offers?category=zuivel-eieren')).data.total, 2);
    assert.ok(s.categories.some((c) => c.name === 'Milchprodukte & Eier'));

    // Abgleich mit der Einkaufsliste
    const list = (await a.get('/api/lists')).data.lists[0].id;
    await a.post(`/api/lists/${list}/items`, { name: 'Butter', quantity: '2' });
    await a.post(`/api/lists/${list}/items`, { name: 'Milch' });
    const brot = (await a.post(`/api/lists/${list}/items`, { name: 'Brot' })).data;
    const items = (await a.get(`/api/lists/${list}/items`)).data.items;
    const by = Object.fromEntries(items.map((i) => [i.name, i]));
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
    assert.equal(calls.length, 1);
    assert.equal(calls[0].key, null, 'ohne Secret wird kein Schlüssel gesendet');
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
