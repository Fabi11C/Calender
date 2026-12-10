// Oberflächen-Test im echten Browser (Chromium) auf Handygröße.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdirSync, readFileSync } from 'node:fs';
import { startWorker, startMockServer } from './helpers.mjs';

const require = createRequire(import.meta.url);
const { chromium, devices } = require('playwright');
const SHOTS = new URL('../.test-state/screenshots/', import.meta.url).pathname;
mkdirSync(SHOTS, { recursive: true });

let w, mock, browser, phoneA, phoneB, a, b;

const day = (n) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Berlin' }).format(new Date(Date.now() + n * 86400000));
const P = (retailer, i, name, brand, price, extra = {}) => ({
  product_id: `${retailer}_${i}`, name, brand, price, original_price: null, quantity: extra.quantity || '1 Stück',
  unit_price: null, unit: null, product_url: `https://www.example.org/${retailer}/${i}`,
  image_url: `https://bilder.example/${retailer}/${i}.svg`, retailer, unified_category: extra.cat || 'overig',
  valid_from: extra.from || day(-1), valid_until: day(3), valid_until_estimated: true, ...extra.raw,
});
const MOCK_OFFERS = {
  aldi_sued: [
    P('aldi_sued', 1, 'Meersalzbutter 250 g', 'PRESIDENT', 2.49, { cat: 'zuivel-eieren', quantity: '250 g', raw: { original_price: 2.99 } }),
    P('aldi_sued', 2, 'Gemahlener Kaffee 1 kg', 'MOREEN', 9.99, { cat: 'koffie-thee', quantity: '1 kg' }),
    P('aldi_sued', 3, 'Räucherlachs 300 g', 'GOLDEN SEAFOOD', 5.99, { cat: 'vis', quantity: '300 g' }),
    P('aldi_sued', 4, 'Bergbauern-Käse 250 g', 'MILSANI', 2.49, { cat: 'kaas', quantity: '250 g', raw: { image_url: null } }),
    P('aldi_sued', 5, 'Glühwein 1 l', 'CASTELLORE', 1.99, { cat: 'wijn', quantity: '1 l', from: day(4) }),
  ],
  aldi_nord: [P('aldi_nord', 1, 'Nordsee-Krabben 100 g', 'ALMARE', 2.99, { cat: 'vis' })],
  netto_de: [P('netto_de', 1, 'Vollmilch 1 l', 'GUT & GÜNSTIG', 0.99, { cat: 'zuivel-eieren' })],
  denns: [P('denns', 1, 'Bio-Süßrahmbutter 250 g', "DENN'S BIO", 3.29, { cat: 'zuivel-eieren', raw: { savings_percentage: 15 } })],
};
// Testbilder statt der echten Bildserver der Märkte
const COLORS = ['#f4d35e', '#ee964b', '#0d3b66', '#83c5be', '#e5989b'];
async function fakeImages(ctx) {
  await ctx.route('https://bilder.example/**', (route) => {
    const n = Number(route.request().url().match(/(\d+)\.svg$/)?.[1] || 0);
    route.fulfill({ contentType: 'image/svg+xml', body: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><rect width="100" height="100" fill="#fff"/><circle cx="50" cy="50" r="38" fill="${COLORS[n % 5]}"/><text x="50" y="58" font-size="22" text-anchor="middle" fill="#fff" font-family="sans-serif">Bild ${n}</text></svg>` });
  });
}
const errors = [];

before(async () => {
  // Angebote kommen von einem nachgebauten PrijsProfeet-Server (netzunabhängig, mit Schlüssel → alle Märkte).
  mock = await startMockServer((req, res) => {
    const url = new URL(req.url, 'http://x');
    if (url.pathname === '/SchoolHolidays') { // OpenHolidays (echte Daten Bayern 2026/27)
      res.writeHead(200, { 'content-type': 'application/json' });
      return res.end(readFileSync(new URL('./fixtures/schulferien-by-2026-2027.json', import.meta.url)));
    }
    const list = MOCK_OFFERS[url.searchParams.get('retailer')] || [];
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ total: list.length, page: 1, page_size: 100, products: list }));
  });
  w = await startWorker({ vars: { OFFERS_API_BASE: mock.url + '/api/v1', PRIJSPROFEET_API_KEY: 'pp_test', MAIL_FROM: 'kalender@example.org', SCHOOL_HOLIDAYS_API: mock.url } });
  browser = await chromium.launch();
  const opts = { ...devices['Pixel 7'], locale: 'de-DE', timezoneId: 'Europe/Berlin' };
  phoneA = await browser.newContext(opts);
  phoneB = await browser.newContext(opts);
  await fakeImages(phoneA);
  await fakeImages(phoneB);
  a = await phoneA.newPage();
  b = await phoneB.newPage();
  for (const p of [a, b]) {
    p.on('pageerror', (e) => errors.push(e.message));
    p.on('console', (m) => m.type() === 'error' && !/Failed to load resource/.test(m.text()) && errors.push(m.text()));
  }
});
after(async () => { await browser?.close(); w?.stop(); mock?.close(); });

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
  await a.getByRole('button', { name: 'Schließen' }).click();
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

test('Einkaufsliste: mehrere Artikel auf einmal, Vorschläge, häufige Artikel', async () => {
  await a.goto(w.base + '/#/einkauf');
  await a.getByRole('button', { name: 'Neue Liste' }).click();
  await a.getByLabel('Name').fill('Wochenende');
  await a.getByRole('button', { name: 'Anlegen' }).click();
  await a.getByRole('button', { name: 'Wochenende' }).waitFor();
  // Häufige Artikel aus früheren Einkäufen (Milch, Butter) als Knöpfe
  await a.getByRole('button', { name: 'Milch hinzufügen' }).waitFor();
  await a.screenshot({ path: SHOTS + '2-haeufig.png' });
  // Mehrere auf einmal, mit Mengen und Dezimalkomma
  await a.getByLabel('Artikel', { exact: true }).fill('Äpfel, 2 Joghurt, 1,5 kg Kartoffeln');
  await a.getByRole('button', { name: 'Hinzufügen' }).click();
  await a.locator('.item', { hasText: 'Kartoffeln' }).waitFor();
  const rows = await a.locator('.item').allInnerTexts();
  assert.ok(rows.some((r) => /Joghurt\s*2/.test(r)), rows.join(' | '));
  assert.ok(rows.some((r) => /Kartoffeln\s*1,5 kg/.test(r)), rows.join(' | '));
  // Vorschlag beim Tippen: „bu“ → Butter, Tastatur bleibt offen
  await a.getByLabel('Artikel', { exact: true }).fill('2 bu');
  await a.getByRole('button', { name: 'Butter hinzufügen' }).waitFor();
  await a.screenshot({ path: SHOTS + '2-vorschlag.png' });
  await a.getByRole('button', { name: 'Butter hinzufügen' }).click();
  await a.locator('.item', { hasText: 'Butter' }).waitFor();
  assert.match(await a.locator('.item', { hasText: 'Butter' }).innerText(), /Butter\s*2/);
  assert.equal(await a.getByLabel('Artikel', { exact: true }).inputValue(), '');
  // Häufig-Tipp fügt direkt hinzu
  await a.getByRole('button', { name: 'Milch hinzufügen' }).click();
  await a.locator('.item', { hasText: 'Milch' }).waitFor();
  // Vorschläge verwalten: Eintrag entfernen
  await a.getByRole('button', { name: 'Liste bearbeiten' }).click();
  await a.getByRole('button', { name: 'Vorschläge verwalten' }).click();
  await a.getByRole('button', { name: 'Äpfel aus den Vorschlägen entfernen' }).click();
  await a.waitForFunction(() => ![...document.querySelectorAll('dialog li')].some((li) => li.textContent.includes('Äpfel')));
  await a.getByRole('button', { name: 'Schließen' }).click();
  // Für die folgenden Tests zurück zur „Einkaufsliste“ und prüfen, dass der Wechsel wirklich passiert ist.
  await a.getByRole('button', { name: /^Einkaufsliste/ }).click();
  await a.waitForURL(/#\/einkauf\/[\w-]+$/, { timeout: 5000 });
  await a.waitForFunction(() => document.querySelector('.chips button[aria-pressed="true"]')?.textContent.startsWith('Einkaufsliste'));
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
  const monthSwims = await a.locator('.month .ev', { hasText: 'Schwimmen' }).count();
  assert.ok(monthSwims >= 3);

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
  // Warten, bis wirklich die Liste (mehrere Tage) zu sehen ist und nicht noch die Tagesansicht des Monats
  await b.waitForFunction(() => !document.querySelector('.cal-head') && document.querySelectorAll('.agenda h3').length > 3);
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

test('Kalender: Feiertage, besondere Tage und Schulferien', async () => {
  await a.goto(w.base + '/#/kalender');
  await a.getByRole('button', { name: 'Monat', exact: true }).click();
  // Monat mit Weihnachten ansteuern (Test läuft auch in anderen Monaten)
  for (let i = 0; i < 24; i++) {
    if (/Dezember 2026/.test(await a.locator('.cal-head h2').innerText())) break;
    const isBefore = await a.evaluate(() => new Date() < new Date('2026-12-01'));
    await a.getByRole('button', { name: isBefore ? 'Nächster Monat' : 'Voriger Monat' }).click();
  }
  const xmas = a.getByRole('button', { name: /^Freitag, 25\. Dezember, 1\. Weihnachtsfeiertag, Weihnachtsferien/ });
  await xmas.waitFor();
  assert.match(await xmas.getAttribute('class'), /holiday/);
  assert.match(await xmas.getAttribute('class'), /school/);
  assert.match(await a.getByRole('button', { name: /^Donnerstag, 24\. Dezember, Heiligabend/ }).getAttribute('class'), /school/);
  assert.doesNotMatch(await a.getByRole('button', { name: /^Mittwoch, 23\. Dezember/ }).getAttribute('class'), /school/);
  await xmas.click();
  await a.locator('.agenda .xtra.holiday', { hasText: '1. Weihnachtsfeiertag' }).waitFor();
  await a.locator('.agenda .xtra.school', { hasText: 'Weihnachtsferien · 24.12.–8.1.' }).waitFor();
  await a.screenshot({ path: SHOTS + '3-feiertage.png' });
  // Schulferien ausblenden
  await a.getByRole('button', { name: 'Feiertage und Ferien einstellen' }).click();
  await a.locator('dialog label', { hasText: 'Schulferien' }).click();
  await a.getByRole('button', { name: 'Übernehmen' }).click();
  await a.waitForFunction(() => !document.querySelector('.month .day.school'));
  assert.equal(await a.locator('.agenda .xtra.school').count(), 0);
  // wieder einblenden
  await a.getByRole('button', { name: 'Feiertage und Ferien einstellen' }).click();
  await a.locator('dialog label', { hasText: 'Schulferien' }).click();
  await a.getByRole('button', { name: 'Übernehmen' }).click();
  await a.locator('.month .day.school').first().waitFor();
  // Listenansicht zeigt besondere Tage auch ohne Termine
  await a.getByRole('button', { name: 'Liste', exact: true }).click();
  await a.locator('.agenda .xtra', { hasText: 'Heiligabend' }).waitFor();
  await a.screenshot({ path: SHOTS + '3-feiertage-liste.png' });
  await a.getByRole('button', { name: 'Monat', exact: true }).click();
  assert.deepEqual(errors, []);
});

test('Angebote: Markt wählen, Karten mit Bildern, Detail, Hinweis in der Einkaufsliste', async () => {
  await a.goto(w.base + '/#/angebote');
  await a.getByRole('tab', { name: 'Aldi Süd' }).waitFor();
  assert.equal(await a.getByRole('tab', { name: 'Aldi Süd' }).getAttribute('aria-pressed'), 'true');
  await a.locator('.ocard', { hasText: 'Meersalzbutter' }).waitFor();
  // Bilder laden; fehlendes Bild → Symbol der Kategorie
  await a.waitForFunction(() => [...document.querySelectorAll('.ocard img.pimg')].filter((i) => i.complete && i.naturalWidth > 0).length >= 4);
  assert.equal(await a.locator('.ocard', { hasText: 'Bergbauern-Käse' }).locator('.pimg.placeholder').innerText(), '🧀');
  assert.match(await a.locator('.ocard', { hasText: 'Meersalzbutter' }).innerText(), /−17 %/);
  await a.getByRole('heading', { name: 'Demnächst (1)' }).waitFor();
  assert.equal(await a.getByRole('link', { name: 'PrijsProfeet' }).first().getAttribute('href'), 'https://www.prijsprofeet.de');
  await a.screenshot({ path: SHOTS + '4-angebote.png' });

  // Märkte auswählen: denn's dazunehmen
  await a.getByRole('button', { name: 'Märkte auswählen' }).click();
  await a.locator('dialog label', { hasText: "denn's Biomarkt" }).click();
  await a.screenshot({ path: SHOTS + '4-maerkte.png' });
  await a.getByRole('button', { name: 'Übernehmen' }).click();
  await a.getByRole('tab', { name: "denn's Biomarkt" }).click();
  await a.locator('.ocard', { hasText: 'Bio-Süßrahmbutter' }).waitFor();
  assert.equal(await a.locator('.ocard').count(), 1);

  // Zurück zu Aldi Süd, suchen, Detail öffnen, auf die Liste setzen
  await a.getByRole('tab', { name: 'Aldi Süd' }).click();
  await a.getByLabel('Angebote durchsuchen').fill('kaffee');
  await a.waitForFunction(() => document.querySelectorAll('.ocard').length === 1);
  await a.locator('.ocard-main', { hasText: 'Gemahlener Kaffee' }).click();
  await a.locator('dialog img.pimg.large').waitFor();
  await a.screenshot({ path: SHOTS + '4-detail.png' });
  await a.getByRole('button', { name: '🛒 Auf die Einkaufsliste' }).click();
  await a.waitForFunction(() => /Auf „Einkaufsliste“ gesetzt/.test(document.getElementById('toast').textContent));

  // Einkaufsliste: „Butter“ zeigt Angebote der gewählten Märkte mit Bild
  await a.goto(w.base + '/#/einkauf');
  await a.locator('.deal', { hasText: 'Meersalzbutter' }).waitFor();
  await a.locator('.deal', { hasText: 'Bio-Süßrahmbutter' }).waitFor();
  assert.equal(await a.locator('.deal', { hasText: 'Nordsee' }).count(), 0, 'Aldi Nord ist nicht gewählt');
  assert.match(await a.locator('.deal', { hasText: 'Meersalzbutter' }).innerText(), /Aldi Süd.*2,49\s€/s);
  await a.locator('.deal', { hasText: 'Gemahlener Kaffee' }).waitFor();
  assert.ok(await a.locator('.deal img.thumb').count() >= 2);
  await a.screenshot({ path: SHOTS + '4-einkauf-angebot.png' });
  // Tippen auf den Hinweis öffnet das Angebot
  await a.locator('.deal', { hasText: 'Meersalzbutter' }).click();
  await a.locator('dialog', { hasText: 'Beim Händler ansehen' }).waitFor();
  await a.getByRole('button', { name: 'Schließen' }).click();
  assert.deepEqual(errors, []);
});

test('Haushalt: Vorrat mit knappen Sachen, Fristen mit Erledigt und im Kalender', async () => {
  await a.goto(w.base + '/#/haushalt/vorrat');
  await a.getByRole('button', { name: 'Neu im Vorrat' }).click();
  await a.getByLabel('Was?').fill('Nudeln');
  await a.getByLabel('Wo?').fill('Keller');
  await a.getByLabel('Menge').fill('2');
  await a.getByLabel('Einheit').fill('Pck.');
  await a.getByLabel('Knapp ab (optional)').fill('1');
  await a.getByRole('button', { name: 'Hinzufügen' }).click();
  await a.locator('.pantry', { hasText: 'Nudeln' }).waitFor();
  await a.getByRole('button', { name: 'Nudeln eins weniger' }).click();
  await a.locator('.pantry .badge.low', { hasText: 'knapp' }).waitFor();
  await a.getByRole('button', { name: '🛒 Alle auf die Liste' }).click();
  await a.waitForFunction(() => /gesetzt/.test(document.getElementById('toast').textContent));
  await a.screenshot({ path: SHOTS + '5-vorrat.png' });

  // Frist mit Vorlage, in 20 Tagen fällig
  const due = new Date(Date.now() + 20 * 86400000).toISOString().slice(0, 10);
  await a.getByRole('button', { name: /Fristen/ }).click();
  await a.getByRole('button', { name: 'Neue Frist' }).click();
  await a.getByRole('button', { name: '🚗 TÜV' }).click();
  assert.equal(await a.getByLabel('Wiederholung').inputValue(), '24');
  await a.getByLabel('Fällig am').fill(due);
  await a.getByRole('button', { name: 'Hinzufügen' }).click();
  await a.getByRole('heading', { name: 'Bald fällig (1)' }).waitFor();
  await a.locator('.deadline', { hasText: 'in 20 Tagen' }).waitFor();
  await a.screenshot({ path: SHOTS + '5-fristen.png' });
  // Im Kalender (Liste) erscheint die Frist
  await a.goto(w.base + '/#/kalender');
  await a.getByRole('button', { name: 'Liste', exact: true }).click();
  await a.locator('.xtra.deadline', { hasText: 'TÜV / HU' }).waitFor();
  await a.getByRole('button', { name: 'Monat', exact: true }).click();
  // Erledigt → rückt 2 Jahre weiter
  await a.goto(w.base + '/#/haushalt/fristen');
  await a.getByRole('button', { name: '✓ Erledigt' }).click();
  await a.locator('dialog').getByRole('button', { name: 'Erledigt' }).click();
  await a.waitForFunction(() => /Nächste Frist/.test(document.getElementById('toast').textContent));
  await a.getByRole('heading', { name: 'Später' }).waitFor();
  assert.deepEqual(errors, []);
});

test('Offline: Einkaufsliste funktioniert ohne Netz und gleicht danach ab', async () => {
  await a.goto(w.base + '/#/einkauf');
  await a.locator('.item', { hasText: 'Butter' }).first().waitFor();
  await phoneA.setOffline(true);
  await a.getByLabel('Artikel', { exact: true }).fill('Offline-Brot, 2 Offline-Eier');
  await a.getByRole('button', { name: 'Hinzufügen' }).click();
  await a.locator('.item.pending', { hasText: 'Offline-Brot' }).waitFor();
  await a.getByText('Keine Verbindung.').waitFor();
  await a.getByLabel('Butter abhaken').first().check();
  await a.getByText(/2 Änderungen warten/).waitFor();
  // App komplett neu laden – ohne Netz (App aus dem Zwischenspeicher, Liste vom Gerät)
  await a.reload();
  await a.locator('.item.pending', { hasText: 'Offline-Eier' }).waitFor({ timeout: 15000 });
  assert.match(await a.locator('.item', { hasText: 'Offline-Eier' }).innerText(), /2/);
  await a.screenshot({ path: SHOTS + '2-offline.png' });
  // Wieder online: alles wird übertragen, Handy B sieht es
  await phoneA.setOffline(false);
  await a.waitForFunction(() => !document.querySelector('.item.pending') && !/warten/.test(document.body.innerText), null, { timeout: 20000 });
  await b.goto(w.base + '/#/einkauf');
  await b.locator('.item', { hasText: 'Offline-Brot' }).waitFor({ timeout: 10000 });
  const bItems = await b.evaluate(() => fetch('/api/lists').then((r) => r.json()).then(async ({ lists }) => {
    const l = lists.find((x) => x.name === 'Einkaufsliste');
    return (await (await fetch(`/api/lists/${l.id}/items`)).json()).items;
  }));
  assert.equal(bItems.filter((i) => i.name === 'Offline-Brot').length, 1, 'genau einmal angelegt');
  assert.equal(bItems.find((i) => i.name === 'Butter' && i.checked) !== undefined, true, 'Abhaken kam an');
  assert.deepEqual(errors.filter((e) => !/Failed to fetch|ERR_INTERNET_DISCONNECTED|NetworkError/.test(e)), []);
});

test('Sicherheits-Header sind gesetzt', async () => {
  const r = await fetch(w.base + '/');
  assert.match(r.headers.get('content-security-policy') || '', /default-src 'self'/);
  assert.equal(r.headers.get('x-content-type-options'), 'nosniff');
});
