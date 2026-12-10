// Passwort vergessen per E-Mail (lokal simuliert: Wrangler legt die Mail als Datei ab).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { startWorker, Client, makeFamily, PASSWORD } from './helpers.mjs';

let w;
before(async () => { w = await startWorker({ vars: { MAIL_FROM: 'kalender@example.org' } }); });
after(() => w?.stop());

// Liest die zuletzt „verschickten“ Mails aus dem Protokoll des lokalen Workers.
async function mailsTo(address, wait = 1500) {
  await new Promise((r) => setTimeout(r, wait));
  const blocks = w.log().split('send_email binding called with MessageBuilder:').slice(1);
  return blocks.filter((b) => b.includes(`To: ${address}`)).map((b) => ({
    subject: b.match(/Subject: (.*)/)[1],
    from: b.match(/From: (.*)/)[1],
    text: readFileSync(b.match(/Text: (\S+)/)[1], 'utf8'),
    html: readFileSync(b.match(/HTML: (\S+)/)[1], 'utf8'),
  }));
}

test('Mail mit Link kommt an, Link setzt neues Passwort, nur einmal nutzbar', async () => {
  const anna = await makeFamily(w.base, 'F', 'Anna');
  const c = new Client(w.base);
  const r = await c.post('/api/password-forgot', { email: anna.creds.email.toUpperCase() });
  assert.equal(r.status, 200);
  const mails = await mailsTo(anna.creds.email);
  assert.equal(mails.length, 1);
  assert.equal(mails[0].subject, 'Neues Passwort für den Familienkalender');
  assert.match(mails[0].from, /kalender@example\.org/);
  assert.match(mails[0].text, /Hallo Anna/);
  const link = mails[0].text.match(/(http\S+#\/passwort\/\S+)/)[1];
  assert.ok(link.startsWith(w.base), 'Link zeigt auf die App');
  assert.ok(mails[0].html.includes(link));
  const token = link.split('/passwort/')[1];

  assert.equal((await c.post('/api/password-reset', { token, password: 'neues-passwort-1' })).status, 200);
  assert.equal((await c.get('/api/me')).data.me.id, anna.me.me.id);
  assert.equal((await anna.get('/api/me')).status, 401, 'alte Sitzung beendet');
  assert.equal((await new Client(w.base).post('/api/login', { email: anna.creds.email, password: PASSWORD })).status, 401);
  assert.equal((await new Client(w.base).post('/api/login', { email: anna.creds.email, password: 'neues-passwort-1' })).status, 200);
  assert.equal((await new Client(w.base).post('/api/password-reset', { token, password: 'nochmal-123' })).status, 404);
});

test('Gleiche Antwort für unbekannte Adressen, keine Mail', async () => {
  const c = new Client(w.base);
  const a = await c.post('/api/password-forgot', { email: 'niemand@example.org' });
  const b = await c.post('/api/password-forgot', { email: 'kaputt' });
  const anna = await makeFamily(w.base);
  const real = await c.post('/api/password-forgot', { email: anna.creds.email });
  assert.equal(a.status, 200);
  assert.deepEqual(a.data, real.data);
  assert.deepEqual(b.data, real.data);
  assert.equal((await mailsTo('niemand@example.org')).length, 0);
});

test('Höchstens eine Mail alle 5 Minuten pro Konto', async () => {
  const anna = await makeFamily(w.base);
  const c = new Client(w.base);
  for (let i = 0; i < 4; i++) assert.equal((await c.post('/api/password-forgot', { email: anna.creds.email })).status, 200);
  assert.equal((await mailsTo(anna.creds.email)).length, 1);
});

test('Ohne eingerichteten Absender: Hinweis auf den Weg über die Familie', async () => {
  const w2 = await startWorker();
  try {
    const anna = await makeFamily(w2.base);
    const r = await new Client(w2.base).post('/api/password-forgot', { email: anna.creds.email });
    assert.equal(r.status, 503);
    assert.match(r.data.error, /nicht eingerichtet/);
  } finally { w2.stop(); }
});
