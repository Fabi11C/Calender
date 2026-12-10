// Konten: Registrieren mit E-Mail und Passwort, Benutzername, Anmelden, Sperre, Zurücksetzen.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startWorker, Client, makeFamily, creds, PASSWORD } from './helpers.mjs';

let w;
before(async () => { w = await startWorker(); });
after(() => w?.stop());

const login = (c, email, password) => c.post('/api/login', { email, password });

test('Registrieren prüft E-Mail und Passwort', async () => {
  const c = new Client(w.base);
  const base = { familyName: 'X', name: 'A', color: '#000000' };
  assert.equal((await c.post('/api/families', { ...base, email: 'keine-mail', password: PASSWORD })).status, 400);
  assert.equal((await c.post('/api/families', { ...base, email: 'a@b.de', password: 'kurz' })).status, 400);
  assert.equal((await c.post('/api/families', { ...base, password: PASSWORD })).status, 400);
});

test('Anmelden auf einem neuen Gerät, E-Mail egal ob groß/klein', async () => {
  const anna = await makeFamily(w.base, 'Familie Huber', 'Anna');
  const phone = new Client(w.base);
  assert.equal((await phone.get('/api/me')).status, 401);
  const r = await login(phone, anna.creds.email.toUpperCase(), PASSWORD);
  assert.equal(r.status, 200);
  const me = (await phone.get('/api/me')).data;
  assert.equal(me.me.id, anna.me.me.id);
  assert.equal(me.me.email, anna.creds.email);
  assert.equal(me.me.hasPassword, true);
});

test('Falsches Passwort und unbekannte E-Mail: gleiche Meldung', async () => {
  const anna = await makeFamily(w.base);
  const c = new Client(w.base);
  const a = await login(c, anna.creds.email, 'falsch-falsch');
  const b = await login(c, 'gibts-nicht@example.org', 'falsch-falsch');
  assert.equal(a.status, 401);
  assert.deepEqual(a.data, b.data);
  assert.equal((await c.get('/api/me')).status, 401);
});

test('Nach 5 Fehlversuchen 15 Minuten gesperrt, auch mit richtigem Passwort', async () => {
  const anna = await makeFamily(w.base);
  const c = new Client(w.base);
  for (let i = 0; i < 5; i++) assert.equal((await login(c, anna.creds.email, 'falsch-' + i)).status, 401);
  const r = await login(c, anna.creds.email, PASSWORD);
  assert.equal(r.status, 429);
  assert.match(r.data.error, /Zu viele Fehlversuche/);
});

test('E-Mail-Adresse kann nur einmal verwendet werden', async () => {
  const anna = await makeFamily(w.base);
  const c = new Client(w.base);
  const r = await c.post('/api/families', { familyName: 'Y', name: 'B', color: '#000000', email: anna.creds.email, password: PASSWORD });
  assert.equal(r.status, 409);
  const j = await c.post('/api/join', { token: anna.me.family.inviteToken, name: 'B', color: '#000000', email: anna.creds.email, password: PASSWORD });
  assert.equal(j.status, 409);
});

test('Benutzername: alle in der Familie sehen ihn, die E-Mail sieht nur man selbst', async () => {
  const anna = await makeFamily(w.base, 'F', 'Anna');
  const ben = new Client(w.base);
  const benCreds = creds();
  await ben.post('/api/join', { token: anna.me.family.inviteToken, name: 'Benni', color: '#e53935', ...benCreds });
  const seen = await anna.get('/api/me');
  assert.deepEqual(seen.data.members.map((m) => m.name), ['Anna', 'Benni']);
  const raw = JSON.stringify(seen.data);
  assert.ok(!raw.includes(benCreds.email), 'fremde E-Mail ist nicht sichtbar');
  assert.ok(!raw.includes('pbkdf2'), 'kein Passwort-Hash in Antworten');
  // Benutzername ist in der Familie eindeutig
  const dup = new Client(w.base);
  assert.equal((await dup.post('/api/join', { token: anna.me.family.inviteToken, name: 'benni', color: '#000000', ...creds() })).status, 409);
  assert.equal((await ben.patch('/api/me', { name: 'ANNA' })).status, 409);
  assert.equal((await ben.patch('/api/me', { name: 'Ben' })).status, 200);
});

test('E-Mail und Passwort ändern: aktuelles Passwort nötig, andere Geräte werden abgemeldet', async () => {
  const anna = await makeFamily(w.base);
  const tablet = new Client(w.base);
  await login(tablet, anna.creds.email, PASSWORD);
  assert.equal((await anna.put('/api/me/credentials', { currentPassword: 'falsch', newPassword: 'neues-passwort' })).status, 403);
  const newMail = creds().email;
  assert.equal((await anna.put('/api/me/credentials', { currentPassword: PASSWORD, email: newMail, newPassword: 'neues-passwort' })).status, 200);
  assert.equal((await anna.get('/api/me')).status, 200, 'dieses Gerät bleibt angemeldet');
  assert.equal((await tablet.get('/api/me')).status, 401, 'anderes Gerät wurde abgemeldet');
  assert.equal((await login(new Client(w.base), anna.creds.email, PASSWORD)).status, 401);
  assert.equal((await login(new Client(w.base), newMail, 'neues-passwort')).status, 200);
});

test('Passwort vergessen: Link von der Ersteller:in, nur einmal, nur für die eigene Familie', async () => {
  const anna = await makeFamily(w.base);
  const ben = new Client(w.base);
  const benCreds = creds();
  await ben.post('/api/join', { token: anna.me.family.inviteToken, name: 'Ben', color: '#000000', ...benCreds });
  const benId = (await ben.get('/api/me')).data.me.id;
  // Ben darf keinen Link erzeugen, fremde Familie auch nicht
  assert.equal((await ben.post(`/api/family/members/${anna.me.me.id}/reset-link`)).status, 403);
  const other = await makeFamily(w.base, 'Andere');
  assert.equal((await other.post(`/api/family/members/${benId}/reset-link`)).status, 404);

  const { data } = await anna.post(`/api/family/members/${benId}/reset-link`);
  // Ein Reset-Link ist kein Geräte-Link
  assert.equal((await new Client(w.base).post('/api/device-login', { token: data.token })).status, 404);
  const newPhone = new Client(w.base);
  assert.equal((await newPhone.post('/api/password-reset', { token: data.token, password: 'kurz' })).status, 400);
  assert.equal((await newPhone.post('/api/password-reset', { token: data.token, password: 'ganz-neu-123' })).status, 200);
  assert.equal((await newPhone.get('/api/me')).data.me.id, benId);
  assert.equal((await ben.get('/api/me')).status, 401, 'alte Sitzungen sind beendet');
  assert.equal((await new Client(w.base).post('/api/password-reset', { token: data.token, password: 'nochmal-123' })).status, 404);
  assert.equal((await login(new Client(w.base), benCreds.email, 'ganz-neu-123')).status, 200);
});

test('Wer die Familie verlässt, dessen Konto ist gelöscht', async () => {
  const anna = await makeFamily(w.base);
  await anna.del('/api/me');
  assert.equal((await login(new Client(w.base), anna.creds.email, PASSWORD)).status, 401);
  // Die E-Mail-Adresse ist wieder frei
  assert.equal((await new Client(w.base).post('/api/families', { familyName: 'Neu', name: 'Anna', color: '#000000', email: anna.creds.email, password: PASSWORD })).status, 201);
});
