// Oberflächen-Test im echten Browser (Chromium) auf Handygröße.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdirSync, readFileSync } from 'node:fs';
import { startWorker } from './helpers.mjs';

const require = createRequire(import.meta.url);
const { chromium, devices } = require('playwright');
const SHOTS = new URL('../.test-state/screenshots/', import.meta.url).pathname;
mkdirSync(SHOTS, { recursive: true });

let w, browser, phoneA, phoneB, a, b;
const errors = [];

before(async () => {
  w = await startWorker({ vars: { OFFERS_SOURCE: 'beispiel', MAIL_FROM: 'kalender@example.org' } }); // Netz-unabhängig: Beispieldaten
  browser = await chromium.launch();
  const opts = { ...devices['Pixel 7'], locale: 'de-DE', timezoneId: 'Europe/Berlin' };
  phoneA = await browser.newContext(opts);
  phoneB = await browser.newContext(opts);
  a = await phoneA.newPage();
  b = await phoneB.newPage();
  for (const p of [a, b]) {
    p.on('pageerror', (e) => errors.push(e.message));
    p.on('console', (m) => m.type() === 'error' && !/Failed to load resource/.test(m.text()) && errors.push(m.text()));
  }
});
after(async () => { await browser?.close(); w?.stop(); });

test('Konto anlegen, Familie gründen, Mitglied per Link einladen', async () => {
  await a.goto(w.base + '/');
  await a.getByRole('heading', { name: 'Anmelden' }).waitFor();
  await a.getByRole('button', { name: 'Neue Familie' }).click();
  await a.getByLabel('Name der Familie').fill('Familie Cerny');
  await a.getByLabel('E-Mail-Adresse').fill('fabian@example.org');
  await a.getByLabel(/^Passwort/).fill('mein-passwort');
  await a.getByLabel(/^Benutzername/).fill('Fabian');
  await a.screenshot({ path: SHOTS + '1-registrieren.png' });
  await a.getByRole('button', { name: 'Familie anlegen' }).click();
  // Wiederherstellungscode wird einmal angezeigt; weiter erst nach Bestätigung.
  await a.getByRole('heading', { name: 'Dein Wiederherstellungscode' }).waitFor();
  const code = await a.locator('.recovery-code').innerText();
  assert.match(code, /^\w{4}-\w{4}-\w{4}$/);
  assert.equal(await a.getByRole('button', { name: 'Weiter zur App' }).isDisabled(), true);
  await a.screenshot({ path: SHOTS + '1-code.png' });
  await a.getByText('Ich habe den Code sicher gespeichert').click();
  await a.getByRole('button', { name: 'Weiter zur App' }).click();
  await a.waitForURL(/#\/kalender/);
  await a.getByRole('link', { name: /Familie/ }).click();
  await a.getByRole('heading', { name: 'Mitglieder' }).waitFor();
  await a.getByText('fabian@example.org').waitFor(); // eigene E-Mail sichtbar

  const me = await a.evaluate(() => fetch('/api/me').then((r) => r.json()));
  await b.goto(`${w.base}/#/einladung/${me.family.inviteToken}`);
  await b.getByRole('heading', { name: /Einladung zu „Familie Cerny“/ }).waitFor();
  await b.getByLabel('E-Mail-Adresse').fill('lena@example.org');
  await b.getByLabel(/^Passwort/).fill('lenas-passwort');
  await b.getByLabel(/^Benutzername/).fill('Lena');
  await b.getByRole('button', { name: 'Farbe #d81b60' }).click();
  await b.screenshot({ path: SHOTS + '1-einladung.png' });
  await b.getByRole('button', { name: 'Konto anlegen und beitreten' }).click();
  await b.getByText('Ich habe den Code sicher gespeichert').click();
  await b.getByRole('button', { name: 'Weiter zur App' }).click();
  await b.waitForURL(/#\/kalender/);

  // Handy A sieht Lena ohne Neuladen (Live-Aktualisierung), aber nicht ihre E-Mail.
  await a.getByText('Lena', { exact: true }).waitFor({ timeout: 8000 });
  assert.equal(await a.getByText('lena@example.org').count(), 0);
  await a.screenshot({ path: SHOTS + '1-familie.png', fullPage: true });
  assert.deepEqual(errors, []);
});

test('Abmelden und mit E-Mail und Passwort wieder anmelden', async () => {
  await b.goto(w.base + '/#/familie');
  await b.getByRole('button', { name: 'Auf diesem Gerät abmelden' }).click();
  await b.locator('dialog').getByRole('button', { name: 'Abmelden' }).click();
  await b.getByRole('heading', { name: 'Anmelden' }).waitFor();
  await b.getByLabel('E-Mail-Adresse').fill('lena@example.org');
  await b.getByLabel('Passwort').fill('falsches-pw');
  await b.locator('form').getByRole('button', { name: 'Anmelden' }).click();
  await b.getByText('E-Mail-Adresse oder Passwort ist falsch').waitFor();
  await b.getByLabel('Passwort').fill('lenas-passwort');
  await b.locator('form').getByRole('button', { name: 'Anmelden' }).click();
  await b.waitForURL(/#\/kalender/);
  await b.getByRole('link', { name: /Familie/ }).click();
  await b.getByText('lena@example.org').waitFor();
});

test('Passwort vergessen: Link von der Ersteller:in', async () => {
  await a.goto(w.base + '/#/familie');
  await a.getByRole('button', { name: 'Passwort-Link für Lena' }).click();
  const url = await a.locator('dialog input').inputValue();
  assert.match(url, /#\/passwort\//);
  await a.getByRole('button', { name: 'Abbrechen' }).click();
  await b.goto(url);
  await b.getByLabel(/^Passwort \(/).fill('lenas-neues-pw');
  await b.getByLabel('Passwort wiederholen').fill('lenas-neues-pw');
  await b.getByRole('button', { name: 'Passwort speichern und anmelden' }).click();
  await b.waitForURL(/#\/kalender/);
  const ok = await b.evaluate(() => fetch('/api/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: 'lena@example.org', password: 'lenas-neues-pw' }) }).then((r) => r.status));
  assert.equal(ok, 200);
  assert.deepEqual(errors, []);
});

test('Passwort vergessen mit Wiederherstellungscode', async () => {
  const c = await browser.newContext({ ...devices['Pixel 7'], locale: 'de-DE' });
  const p = await c.newPage();
  p.on('pageerror', (e) => errors.push(e.message));
  // Eigenes Konto anlegen und Code merken
  const me = await a.evaluate(() => fetch('/api/me').then((r) => r.json()));
  await p.goto(`${w.base}/#/einladung/${me.family.inviteToken}`);
  await p.getByLabel('E-Mail-Adresse').fill('oma@example.org');
  await p.getByLabel(/^Passwort/).fill('omas-passwort');
  await p.getByLabel(/^Benutzername/).fill('Oma');
  await p.getByRole('button', { name: 'Konto anlegen und beitreten' }).click();
  const code = await p.locator('.recovery-code').innerText();
  await p.getByText('Ich habe den Code sicher gespeichert').click();
  await p.getByRole('button', { name: 'Weiter zur App' }).click();
  await p.waitForURL(/#\/kalender/);
  await p.evaluate(() => fetch('/api/logout', { method: 'POST' }));
  await p.goto(w.base + '/#/');
  await p.reload();
  // Passwort vergessen → Code eingeben (klein geschrieben, mit Leerzeichen)
  await p.locator('form').getByLabel('E-Mail-Adresse').fill('oma@example.org');
  await p.getByRole('button', { name: 'Passwort vergessen?' }).click();
  await p.getByLabel('Wiederherstellungscode').fill(code.toLowerCase().replace(/-/g, ' '));
  await p.getByLabel(/^Neues Passwort/).fill('omas-neues-pw');
  await p.screenshot({ path: SHOTS + '1-code-vergessen.png' });
  await p.getByRole('button', { name: 'Passwort ändern' }).click();
  await p.getByRole('heading', { name: 'Neues Passwort gespeichert' }).waitFor();
  assert.notEqual(await p.locator('.recovery-code').innerText(), code);
  await p.getByText('Ich habe den Code sicher gespeichert').click();
  await p.getByRole('button', { name: 'Weiter zur App' }).click();
  await p.waitForURL(/#\/kalender/);
  // Neuen Code in „Familie“ erstellen
  await p.getByRole('link', { name: /Familie/ }).click();
  await p.getByRole('button', { name: 'Neuen Wiederherstellungscode erstellen' }).click();
  await p.getByLabel('Dein Passwort zur Bestätigung').fill('omas-neues-pw');
  await p.getByRole('button', { name: 'Code erstellen', exact: true }).click();
  await p.locator('dialog .recovery-code').waitFor();
  await c.close();
  assert.deepEqual(errors, []);
});

test('Passwort vergessen per E-Mail', async () => {
  const c = await browser.newContext({ ...devices['Pixel 7'], locale: 'de-DE' });
  const p = await c.newPage();
  p.on('pageerror', (e) => errors.push(e.message));
  await p.goto(w.base + '/');
  await p.getByLabel('E-Mail-Adresse').fill('lena@example.org');
  await p.getByRole('button', { name: 'Passwort vergessen?' }).click();
  await p.getByRole('button', { name: 'Stattdessen Link per E-Mail' }).click();
  assert.equal(await p.locator('dialog input[name=email]').inputValue(), 'lena@example.org');
  await p.getByRole('button', { name: 'Link schicken' }).click();
  await p.getByText(/Falls es ein Konto mit dieser E-Mail-Adresse gibt/).waitFor();
  await p.screenshot({ path: SHOTS + '1-passwort-vergessen.png' });
  await new Promise((r) => setTimeout(r, 1000));
  const block = w.log().split('send_email binding called with MessageBuilder:').filter((b) => b.includes('To: lena@example.org')).pop();
  const text = readFileSync(block.match(/Text: (\S+)/)[1], 'utf8');
  const link = text.match(/(http\S+#\/passwort\/\S+)/)[1];
  await p.goto(link);
  await p.getByLabel(/^Passwort \(/).fill('per-mail-neu-1');
  await p.getByLabel('Passwort wiederholen').fill('per-mail-neu-1');
  await p.getByRole('button', { name: 'Passwort speichern und anmelden' }).click();
  await p.waitForURL(/#\/kalender/);
  await c.close();
  // Das Zurücksetzen meldet alle Geräte ab – Handy B für die weiteren Tests neu anmelden.
  await b.goto(w.base + '/#/kalender');
  await b.locator('form').getByLabel('E-Mail-Adresse').fill('lena@example.org');
  await b.locator('form').getByLabel('Passwort').fill('per-mail-neu-1');
  await b.locator('form').getByRole('button', { name: 'Anmelden' }).click();
  await b.waitForURL(/#\/kalender/);
  await b.getByRole('link', { name: /Einkauf/ }).waitFor();
  assert.deepEqual(errors, []);
});

test('App ist installierbar (Manifest und Service Worker)', async () => {
  const manifest = await a.evaluate(() => fetch('/manifest.webmanifest').then((r) => r.json()));
  assert.equal(manifest.display, 'standalone');
  assert.ok(manifest.icons.some((i) => i.sizes === '512x512'));
  const sw = await a.evaluate(async () => (await navigator.serviceWorker.ready).active?.scriptURL);
  assert.match(sw, /sw\.js$/);
});

test('Einkaufsliste: Änderungen erscheinen auf dem anderen Handy', async () => {
  await a.goto(w.base + '/#/einkauf');
  await b.goto(w.base + '/#/einkauf');
  await a.getByLabel('Artikel', { exact: true }).fill('Milch');
  await a.getByLabel('Menge').fill('2 l');
  await a.getByRole('button', { name: 'Hinzufügen' }).click();
  await a.getByLabel('Artikel', { exact: true }).fill('Butter');
  await a.getByRole('button', { name: 'Hinzufügen' }).click();
  // Handy B sieht beide Artikel innerhalb weniger Sekunden.
  const t0 = Date.now();
  const reqs = [];
  b.on('request', (r) => r.url().includes('/api/') && reqs.push(`${Date.now() - t0} ${r.method()} ${r.url().replace(w.base, '')}`));
  try {
    await b.getByText('Butter', { exact: true }).waitFor({ timeout: 8000 });
  } catch (e) {
    console.log('B-Anfragen:', reqs, 'Hash:', await b.evaluate(() => location.hash), 'Text:', await b.locator('main').innerText());
    throw e;
  }
  await b.getByText('Milch', { exact: true }).waitFor({ timeout: 8000 });
  const ms = Date.now() - t0;
  assert.ok(ms < 8000, `Synchronisation dauerte ${ms} ms`);
  // B hakt Milch ab, A sieht es.
  await b.getByLabel('Milch abhaken').check();
  await a.getByRole('heading', { name: 'Erledigt (1)' }).waitFor({ timeout: 8000 });
  // Zweite Liste anlegen
  await a.getByRole('button', { name: 'Neue Liste' }).click();
  await a.getByLabel('Name').fill('Drogerie');
  await a.getByRole('button', { name: 'Anlegen' }).click();
  await a.getByRole('button', { name: 'Drogerie' }).waitFor();
  await b.getByRole('button', { name: 'Drogerie' }).waitFor({ timeout: 8000 });
  await a.getByRole('button', { name: /Einkaufsliste/ }).click();
  await a.getByText('Butter', { exact: true }).waitFor();
  await a.screenshot({ path: SHOTS + '2-einkauf.png' });
  assert.equal(await a.getByText('null', { exact: true }).count(), 0);
  assert.deepEqual(errors, []);
});

test('Kalender: Termin anlegen, Serie, Listenansicht, Einzeltermin löschen', async () => {
  await a.goto(w.base + '/#/kalender');
  await a.getByRole('button', { name: 'Monat', exact: true }).click();
  await a.getByRole('button', { name: 'Neuer Termin' }).click();
  await a.getByLabel('Titel').fill('Schwimmen');
  await a.getByLabel('Beginn Uhrzeit').fill('16:00');
  await a.getByLabel('Beginn Uhrzeit').dispatchEvent('change');
  assert.equal(await a.getByLabel('Ende Uhrzeit').inputValue(), '17:00'); // Dauer bleibt 1 h
  await a.getByLabel('Wiederholung').selectOption({ label: 'Wöchentlich' });
  await a.locator('.members-pick label', { hasText: 'Lena' }).click();
  await a.screenshot({ path: SHOTS + '3-termin-dialog.png' });
  await a.getByRole('button', { name: 'Speichern' }).click();
  await a.locator('.agenda .event', { hasText: 'Schwimmen' }).waitFor();
  assert.ok(await a.locator('.month .ev', { hasText: 'Schwimmen' }).count() >= 3);

  await a.getByRole('button', { name: 'Neuer Termin' }).click();
  await a.getByLabel('Titel').fill('Oma Geburtstag');
  await a.getByText('Ganztägig').click();
  await a.getByRole('button', { name: 'Speichern' }).click();
  await a.locator('.agenda .event', { hasText: 'Oma Geburtstag' }).waitFor();
  await a.screenshot({ path: SHOTS + '3-monat.png' });

  // Handy B sieht den Termin in der Listenansicht
  await b.goto(w.base + '/#/kalender');
  await b.getByRole('button', { name: 'Liste', exact: true }).click();
  await b.locator('.event', { hasText: 'Oma Geburtstag' }).waitFor({ timeout: 8000 });
  const swims = await b.locator('.event', { hasText: 'Schwimmen' }).allInnerTexts();
  await b.screenshot({ path: SHOTS + '3-liste.png' });
  assert.ok(swims.length >= 8, JSON.stringify(swims));
  await b.screenshot({ path: SHOTS + '3-liste.png' });

  // B löscht nur das nächste Schwimmen
  const before = await b.locator('.event', { hasText: 'Schwimmen' }).count();
  await b.locator('.event', { hasText: 'Schwimmen' }).first().click();
  await b.getByRole('button', { name: 'Löschen' }).click();
  await b.getByRole('button', { name: 'Nur diesen Termin' }).click();
  await b.waitForFunction((n) => document.querySelectorAll('.event').length && [...document.querySelectorAll('.event')].filter((e) => e.textContent.includes('Schwimmen')).length === n - 1, before);
  assert.deepEqual(errors, []);
});

test('Angebote: Suche, Kennzeichnung, Hinweis in der Einkaufsliste', async () => {
  await a.goto(w.base + '/#/angebote');
  await a.getByText('BEISPIELDATEN:').waitFor();
  await a.getByText('Angebote über').waitFor();
  assert.equal(await a.getByRole('link', { name: 'PrijsProfeet' }).getAttribute('href'), 'https://www.prijsprofeet.de');
  await a.screenshot({ path: SHOTS + '4-angebote.png' });
  await a.getByLabel('Angebote durchsuchen').fill('kaffee');
  await a.waitForFunction(() => document.querySelectorAll('.offer').length === 1);
  await a.getByRole('button', { name: /Röstkaffee.*Einkaufsliste/ }).click();
  await a.getByText(/Auf „Einkaufsliste“ gesetzt/).waitFor();

  // In der Einkaufsliste: „Butter“ (aus dem früheren Test) zeigt das Angebot an.
  await a.goto(w.base + '/#/einkauf');
  await a.locator('.deal', { hasText: 'Markenbutter' }).waitFor();
  await a.locator('.deal', { hasText: 'Röstkaffee' }).waitFor();
  assert.match(await a.locator('.deal', { hasText: 'Markenbutter' }).innerText(), /Aldi Süd.*1,79\s€.*BEISPIELDATEN/s);
  await a.getByText('Angebote über').waitFor();
  await a.screenshot({ path: SHOTS + '4-einkauf-angebot.png' });
  assert.deepEqual(errors, []);
});

test('Sicherheits-Header sind gesetzt', async () => {
  const r = await fetch(w.base + '/');
  assert.match(r.headers.get('content-security-policy') || '', /default-src 'self'/);
  assert.equal(r.headers.get('x-content-type-options'), 'nosniff');
});
