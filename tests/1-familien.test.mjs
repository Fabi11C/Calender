import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startWorker, Client, makeFamily, creds } from './helpers.mjs';

let w;
before(async () => { w = await startWorker(); });
after(() => w?.stop());

test('ohne Anmeldung kein Zugriff', async () => {
  const c = new Client(w.base);
  assert.equal((await c.get('/api/me')).status, 401);
  assert.equal((await c.get('/api/rev')).status, 401);
});

test('Familie anlegen: Cookie ist HttpOnly, Daten minimal', async () => {
  const r = await fetch(w.base + '/api/families', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ familyName: 'Müller', name: 'Fabian', color: '#43a047', ...creds() }),
  });
  assert.equal(r.status, 201);
  const cookie = r.headers.get('set-cookie');
  assert.match(cookie, /HttpOnly/);
  assert.match(cookie, /SameSite=Lax/);
  assert.match(cookie, /Secure/);
});

test('Eingaben werden geprüft', async () => {
  const c = new Client(w.base);
  assert.equal((await c.post('/api/families', { ...creds(), familyName: '', name: 'A', color: '#000000' })).status, 400);
  assert.equal((await c.post('/api/families', { ...creds(), familyName: 'X', name: 'A', color: 'red' })).status, 400);
  assert.equal((await c.post('/api/families', { ...creds(), familyName: 'X'.repeat(61), name: 'A', color: '#000000' })).status, 400);
  const r = await c.req('POST', '/api/families', undefined, { 'content-type': 'text/plain' });
  assert.equal(r.status, 415);
});

test('Einladen, beitreten, Mitglieder sehen', async () => {
  const anna = await makeFamily(w.base, 'Familie Huber', 'Anna');
  const token = anna.me.family.inviteToken;
  const guest = new Client(w.base);
  const info = await guest.get('/api/invite/' + token);
  assert.equal(info.status, 200);
  assert.deepEqual(info.data, { familyName: 'Familie Huber' }); // keine Namen der Mitglieder
  assert.equal((await guest.post('/api/join', { ...creds(), token, name: 'Ben', color: '#e53935' })).status, 201);
  const me = (await guest.get('/api/me')).data;
  assert.equal(me.family.id, anna.me.family.id);
  assert.equal(me.me.isOwner, false);
  assert.deepEqual(me.members.map((m) => m.name), ['Anna', 'Ben']);
});

test('Ungültige Einladung und neuer Link', async () => {
  const anna = await makeFamily(w.base);
  const old = anna.me.family.inviteToken;
  const g = new Client(w.base);
  assert.equal((await g.get('/api/invite/falsch')).status, 404);
  assert.equal((await g.post('/api/join', { ...creds(), token: 'falsch', name: 'X', color: '#000000' })).status, 404);
  const r = await anna.post('/api/family/invite');
  assert.equal(r.status, 200);
  assert.notEqual(r.data.inviteToken, old);
  assert.equal((await g.get('/api/invite/' + old)).status, 404);
  // Nur die Erstellerin darf den Link erneuern.
  await g.post('/api/join', { ...creds(), token: r.data.inviteToken, name: 'Ben', color: '#000000' });
  assert.equal((await g.post('/api/family/invite')).status, 403);
});

test('Geräte-Link: einmal nutzbar, gleiches Mitglied', async () => {
  const anna = await makeFamily(w.base);
  const { data } = await anna.post('/api/me/device-link');
  const tablet = new Client(w.base);
  assert.equal((await tablet.post('/api/device-login', { token: data.token })).status, 200);
  assert.equal((await tablet.get('/api/me')).data.me.id, anna.me.me.id);
  const other = new Client(w.base);
  assert.equal((await other.post('/api/device-login', { token: data.token })).status, 404);
});

test('Abmelden, Profil ändern, Familie verlassen und löschen', async () => {
  const anna = await makeFamily(w.base);
  const ben = new Client(w.base);
  await ben.post('/api/join', { ...creds(), token: anna.me.family.inviteToken, name: 'Ben', color: '#000000' });
  assert.equal((await ben.patch('/api/me', { name: 'Benni', color: '#ff0000' })).status, 200);
  assert.equal((await anna.get('/api/me')).data.members[1].name, 'Benni');
  // Ben darf Anna nicht entfernen, Anna darf Ben entfernen.
  assert.equal((await ben.del('/api/family/members/' + anna.me.me.id)).status, 403);
  const benId = (await ben.get('/api/me')).data.me.id;
  assert.equal((await anna.del('/api/family/members/' + benId)).status, 200);
  assert.equal((await ben.get('/api/me')).status, 401);
  // Verlässt die Erstellerin als Letzte die Familie, wird alles gelöscht.
  assert.equal((await anna.del('/api/me')).status, 200);
  assert.equal((await anna.get('/api/me')).status, 401);
  assert.equal((await new Client(w.base).get('/api/invite/' + anna.me.family.inviteToken)).status, 404);

  const c = await makeFamily(w.base);
  assert.equal((await c.post('/api/logout')).status, 200);
  assert.equal((await c.get('/api/me')).status, 401);
});

test('Besitz geht beim Verlassen weiter', async () => {
  const anna = await makeFamily(w.base);
  const ben = new Client(w.base);
  await ben.post('/api/join', { ...creds(), token: anna.me.family.inviteToken, name: 'Ben', color: '#000000' });
  await anna.del('/api/me');
  assert.equal((await ben.get('/api/me')).data.me.isOwner, true);
});

test('Fremde Herkunft wird abgewiesen', async () => {
  const anna = await makeFamily(w.base);
  const r = await anna.req('POST', '/api/family/invite', {}, { origin: 'https://boese.example' });
  assert.equal(r.status, 403);
});

test('Familien sind getrennt: Mitglied einer anderen Familie entfernen geht nicht', async () => {
  const a = await makeFamily(w.base, 'A', 'A1');
  const b = await makeFamily(w.base, 'B', 'B1');
  const bm = new Client(w.base);
  await bm.post('/api/join', { ...creds(), token: b.me.family.inviteToken, name: 'B2', color: '#000000' });
  const b2 = (await bm.get('/api/me')).data.me.id;
  assert.equal((await a.del('/api/family/members/' + b2)).status, 404);
  assert.equal((await b.get('/api/me')).data.members.length, 2);
  assert.notEqual((await a.get('/api/me')).data.family.id, (await b.get('/api/me')).data.family.id);
});
