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
