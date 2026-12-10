import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startWorker, Client, makeFamily, creds } from './helpers.mjs';

let w;
before(async () => { w = await startWorker(); });
after(() => w?.stop());

test('Neue Familie hat eine Standardliste', async () => {
  const a = await makeFamily(w.base);
  const { data } = await a.get('/api/lists');
  assert.equal(data.lists.length, 1);
  assert.equal(data.lists[0].name, 'Einkaufsliste');
});

test('Listen und Artikel: anlegen, ändern, abhaken, löschen', async () => {
  const a = await makeFamily(w.base);
  const list = (await a.post('/api/lists', { name: 'Drogerie' })).data;
  const milk = (await a.post(`/api/lists/${list.id}/items`, { name: 'Milch', quantity: '2 l' })).data;
  assert.equal(milk.quantity, '2 l');
  const bread = (await a.post(`/api/lists/${list.id}/items`, { name: 'Brot' })).data;
  assert.equal(bread.quantity, '');
  assert.equal((await a.patch('/api/items/' + milk.id, { checked: true })).data.checked, true);
  assert.equal((await a.patch('/api/items/' + bread.id, { quantity: '1' })).data.quantity, '1');
  let items = (await a.get(`/api/lists/${list.id}/items`)).data.items;
  assert.deepEqual(items.map((i) => [i.name, i.checked]), [['Brot', false], ['Milch', true]]); // offene zuerst
  const lists = (await a.get('/api/lists')).data.lists;
  assert.deepEqual(lists.find((l) => l.id === list.id), { id: list.id, name: 'Drogerie', total: 2, open: 1 });
  await a.post(`/api/lists/${list.id}/clear-checked`);
  items = (await a.get(`/api/lists/${list.id}/items`)).data.items;
  assert.deepEqual(items.map((i) => i.name), ['Brot']);
  assert.equal((await a.del('/api/items/' + bread.id)).status, 200);
  assert.equal((await a.patch(`/api/lists/${list.id}`, { name: 'dm' })).status, 200);
  assert.equal((await a.del(`/api/lists/${list.id}`)).status, 200);
  assert.equal((await a.get(`/api/lists/${list.id}/items`)).status, 404);
});

test('Eingaben werden geprüft', async () => {
  const a = await makeFamily(w.base);
  const id = (await a.get('/api/lists')).data.lists[0].id;
  assert.equal((await a.post(`/api/lists/${id}/items`, { name: '' })).status, 400);
  assert.equal((await a.post(`/api/lists/${id}/items`, { name: 'x'.repeat(101) })).status, 400);
  const it = (await a.post(`/api/lists/${id}/items`, { name: 'Ei' })).data;
  assert.equal((await a.patch('/api/items/' + it.id, { checked: 'ja' })).status, 400);
});

test('Änderungen erhöhen den Zähler (Grundlage der Live-Aktualisierung)', async () => {
  const a = await makeFamily(w.base);
  const b = new Client(w.base);
  await b.post('/api/join', { ...creds(), token: a.me.family.inviteToken, name: 'B', color: '#000000' });
  const id = (await a.get('/api/lists')).data.lists[0].id;
  const before = (await b.get('/api/rev')).data.rev;
  await a.post(`/api/lists/${id}/items`, { name: 'Äpfel' });
  assert.ok((await b.get('/api/rev')).data.rev > before);
  assert.equal((await b.get(`/api/lists/${id}/items`)).data.items[0].name, 'Äpfel');
});

test('Familien sind getrennt: keine fremden Listen und Artikel', async () => {
  const a = await makeFamily(w.base, 'A');
  const b = await makeFamily(w.base, 'B');
  const aList = (await a.get('/api/lists')).data.lists[0].id;
  const aItem = (await a.post(`/api/lists/${aList}/items`, { name: 'Geheim' })).data.id;
  const aRev = (await a.get('/api/rev')).data.rev;

  assert.equal((await b.get('/api/lists')).data.lists.length, 1);
  assert.notEqual((await b.get('/api/lists')).data.lists[0].id, aList);
  assert.equal((await b.get(`/api/lists/${aList}/items`)).status, 404);
  assert.equal((await b.post(`/api/lists/${aList}/items`, { name: 'Eindringling' })).status, 404);
  assert.equal((await b.patch(`/api/lists/${aList}`, { name: 'gehackt' })).status, 404);
  assert.equal((await b.post(`/api/lists/${aList}/clear-checked`)).status, 404);
  assert.equal((await b.del(`/api/lists/${aList}`)).status, 404);
  assert.equal((await b.patch('/api/items/' + aItem, { checked: true })).status, 404);
  assert.equal((await b.del('/api/items/' + aItem)).status, 404);

  const items = (await a.get(`/api/lists/${aList}/items`)).data.items;
  assert.deepEqual(items.map((i) => [i.name, i.checked]), [['Geheim', false]]);
  assert.equal((await a.get('/api/lists')).data.lists[0].name, 'Einkaufsliste');
  assert.equal((await a.get('/api/rev')).data.rev, aRev); // B hat bei A nichts ausgelöst
});

test('Löschen der Familie entfernt auch Listen und Artikel', async () => {
  const a = await makeFamily(w.base);
  const id = (await a.get('/api/lists')).data.lists[0].id;
  await a.post(`/api/lists/${id}/items`, { name: 'X' });
  await a.del('/api/family');
  const b = await makeFamily(w.base);
  assert.equal((await b.get(`/api/lists/${id}/items`)).status, 404);
});

test('Mehrere Artikel auf einmal', async () => {
  const a = await makeFamily(w.base);
  const id = (await a.get('/api/lists')).data.lists[0].id;
  const r = await a.post(`/api/lists/${id}/items/bulk`, { items: [{ name: 'Milch' }, { name: 'Butter', quantity: '2' }, { name: 'Hack', quantity: '500 g' }] });
  assert.equal(r.status, 201);
  assert.equal(r.data.items.length, 3);
  const items = (await a.get(`/api/lists/${id}/items`)).data.items;
  assert.deepEqual(items.map((i) => [i.name, i.quantity]), [['Milch', ''], ['Butter', '2'], ['Hack', '500 g']], 'Reihenfolge bleibt');
  assert.equal((await a.post(`/api/lists/${id}/items/bulk`, { items: [] })).status, 400);
  assert.equal((await a.post(`/api/lists/${id}/items/bulk`, { items: [{ name: '' }] })).status, 400);
  assert.equal((await a.post(`/api/lists/${id}/items/bulk`, { items: Array(51).fill({ name: 'X' }) })).status, 400);
});

test('Vorschläge: häufig gekaufte zuerst, Schreibweise egal, löschbar', async () => {
  const a = await makeFamily(w.base);
  const id = (await a.get('/api/lists')).data.lists[0].id;
  for (const n of ['Milch', 'milch ', 'MILCH', 'Brot', 'Brot', 'Eier']) await a.post(`/api/lists/${id}/items`, { name: n });
  await a.post(`/api/lists/${id}/items/bulk`, { items: [{ name: 'Käse', quantity: '200 g' }] });
  const s = (await a.get('/api/items/suggestions')).data.suggestions;
  assert.deepEqual(s.map((x) => [x.name, x.uses]).slice(0, 2), [['MILCH', 3], ['Brot', 2]]);
  assert.equal(s.find((x) => x.name === 'Käse').quantity, '200 g');
  assert.equal((await a.del('/api/items/suggestions/' + encodeURIComponent('käse'))).status, 200);
  assert.ok(!(await a.get('/api/items/suggestions')).data.suggestions.some((x) => x.name === 'Käse'));
});

test('Familien sind getrennt: Vorschläge und Mehrfach-Eingabe', async () => {
  const a = await makeFamily(w.base, 'A');
  const b = await makeFamily(w.base, 'B');
  const aList = (await a.get('/api/lists')).data.lists[0].id;
  await a.post(`/api/lists/${aList}/items`, { name: 'Geheimrezept-Zutat' });
  assert.equal((await b.post(`/api/lists/${aList}/items/bulk`, { items: [{ name: 'X' }] })).status, 404);
  assert.deepEqual((await b.get('/api/items/suggestions')).data.suggestions, []);
  await b.del('/api/items/suggestions/' + encodeURIComponent('geheimrezept-zutat'));
  assert.equal((await a.get('/api/items/suggestions')).data.suggestions.length, 1, 'B kann A nichts löschen');
  assert.equal((await new Client(w.base).get('/api/items/suggestions')).status, 401);
});

test('Offline-Modus: doppelt gesendete Artikel entstehen nur einmal', async () => {
  const a = await makeFamily(w.base);
  const id = (await a.get('/api/lists')).data.lists[0].id;
  const first = await a.post(`/api/lists/${id}/items`, { name: 'Milch', clientId: 'tmp-abcdef12' });
  const again = await a.post(`/api/lists/${id}/items`, { name: 'Milch', clientId: 'tmp-abcdef12' });
  assert.equal(first.status, 201);
  assert.equal(again.status, 200);
  assert.equal(again.data.id, first.data.id);
  assert.equal(first.data.clientId, 'tmp-abcdef12');
  const bulk1 = await a.post(`/api/lists/${id}/items/bulk`, { items: [{ name: 'Brot', clientId: 'tmp-brot0001' }, { name: 'Eier', clientId: 'tmp-eier0001' }] });
  const bulk2 = await a.post(`/api/lists/${id}/items/bulk`, { items: [{ name: 'Brot', clientId: 'tmp-brot0001' }, { name: 'Käse', clientId: 'tmp-kaese001' }] });
  assert.equal(bulk1.data.items.length, 2);
  assert.deepEqual(bulk2.data.items.map((i) => i.name), ['Käse']);
  const names = (await a.get(`/api/lists/${id}/items`)).data.items.map((i) => i.name).sort();
  assert.deepEqual(names, ['Brot', 'Eier', 'Käse', 'Milch']);
  assert.equal((await a.post(`/api/lists/${id}/items`, { name: 'X', clientId: 'kurz' })).status, 400);
  // Kennungen einer anderen Familie stören nicht
  const b = await makeFamily(w.base);
  const bList = (await b.get('/api/lists')).data.lists[0].id;
  assert.equal((await b.post(`/api/lists/${bList}/items`, { name: 'Milch', clientId: 'tmp-abcdef12' })).status, 201);
});
