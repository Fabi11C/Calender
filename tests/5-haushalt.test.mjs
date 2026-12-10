// Haushalt: Vorrat und Fristen, inkl. Trennung der Familien.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startWorker, Client, makeFamily } from './helpers.mjs';
import { addMonths } from '../src/recurrence.js';

let w;
before(async () => { w = await startWorker(); });
after(() => w?.stop());

test('Monate addieren (Monatsende)', () => {
  assert.equal(addMonths('2026-01-31', 1), '2026-02-28');
  assert.equal(addMonths('2028-01-31', 1), '2028-02-29');
  assert.equal(addMonths('2026-11-15', 24), '2028-11-15');
  assert.equal(addMonths('2026-12-10', 1), '2027-01-10');
});

test('Vorrat: anlegen, +/−, ändern, löschen', async () => {
  const a = await makeFamily(w.base);
  const r = await a.post('/api/pantry', { name: 'Nudeln', location: 'Keller', amount: 3, unit: 'Pck.', minAmount: 2, bestBefore: '2027-06-30' });
  assert.equal(r.status, 201);
  const id = r.data.id;
  assert.equal((await a.patch('/api/pantry/' + id, { delta: -1 })).data.amount, 2);
  assert.equal((await a.patch('/api/pantry/' + id, { delta: -5 })).data.amount, 0, 'nie unter 0');
  const p = (await a.patch('/api/pantry/' + id, { amount: '1,5', location: 'Vorratsschrank' })).data;
  assert.deepEqual([p.amount, p.location, p.minAmount, p.bestBefore], [1.5, 'Vorratsschrank', 2, '2027-06-30']);
  assert.equal((await a.get('/api/pantry')).data.items.length, 1);
  assert.equal((await a.post('/api/pantry', { name: '' })).status, 400);
  assert.equal((await a.post('/api/pantry', { name: 'X', amount: -1 })).status, 400);
  assert.equal((await a.post('/api/pantry', { name: 'X', bestBefore: '2027-02-30' })).status, 400);
  assert.equal((await a.del('/api/pantry/' + id)).status, 200);
  assert.deepEqual((await a.get('/api/pantry')).data.items, []);
});

test('Fristen: wiederkehrend rückt weiter, einmalig verschwindet, erscheint im Kalender', async () => {
  const a = await makeFamily(w.base);
  const tuv = (await a.post('/api/deadlines', { title: 'TÜV Auto', dueDate: '2027-03-31', repeatMonths: 24, remindDays: 60, memberId: a.me.me.id })).data.id;
  const pass = (await a.post('/api/deadlines', { title: 'Reisepass Ben', dueDate: '2027-01-15' })).data.id;
  const list = (await a.get('/api/deadlines')).data.deadlines;
  assert.deepEqual(list.map((d) => [d.title, d.dueDate, d.remindDays]), [['Reisepass Ben', '2027-01-15', 30], ['TÜV Auto', '2027-03-31', 60]]);
  const extras = (await a.get('/api/calendar-extras?from=2027-01-01&to=2027-01-31')).data;
  assert.deepEqual(extras.deadlines.map((d) => d.title), ['Reisepass Ben']);
  assert.deepEqual((await a.post(`/api/deadlines/${tuv}/done`)).data, { next: '2029-03-31' });
  assert.deepEqual((await a.post(`/api/deadlines/${pass}/done`)).data, { next: null });
  assert.deepEqual((await a.get('/api/deadlines')).data.deadlines.map((d) => d.dueDate), ['2029-03-31']);
  assert.equal((await a.patch('/api/deadlines/' + tuv, { title: 'TÜV + AU' })).status, 200);
  assert.equal((await a.get('/api/deadlines')).data.deadlines[0].title, 'TÜV + AU');
  assert.equal((await a.post('/api/deadlines', { title: 'X', dueDate: 'morgen' })).status, 400);
  assert.equal((await a.post('/api/deadlines', { title: 'X', dueDate: '2027-01-01', repeatMonths: 0 })).status, 400);
});

test('Familien sind getrennt: Vorrat und Fristen', async () => {
  const a = await makeFamily(w.base, 'A');
  const b = await makeFamily(w.base, 'B');
  const pid = (await a.post('/api/pantry', { name: 'Geheimvorrat' })).data.id;
  const did = (await a.post('/api/deadlines', { title: 'Geheimfrist', dueDate: '2027-01-15' })).data.id;
  assert.deepEqual((await b.get('/api/pantry')).data.items, []);
  assert.deepEqual((await b.get('/api/deadlines')).data.deadlines, []);
  assert.deepEqual((await b.get('/api/calendar-extras?from=2027-01-01&to=2027-01-31')).data.deadlines, []);
  assert.equal((await b.patch('/api/pantry/' + pid, { delta: -1 })).status, 404);
  assert.equal((await b.del('/api/pantry/' + pid)).status, 404);
  assert.equal((await b.patch('/api/deadlines/' + did, { title: 'x' })).status, 404);
  assert.equal((await b.post(`/api/deadlines/${did}/done`)).status, 404);
  assert.equal((await b.del('/api/deadlines/' + did)).status, 404);
  assert.equal((await b.post('/api/deadlines', { title: 'X', dueDate: '2027-01-01', memberId: a.me.me.id })).status, 400);
  assert.equal((await a.get('/api/pantry')).data.items[0].amount, 1);
  assert.equal((await new Client(w.base).get('/api/pantry')).status, 401);
});
