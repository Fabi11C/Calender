// Oberflächen-Test im echten Browser (Chromium) auf Handygröße.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
import { startWorker } from './helpers.mjs';

const require = createRequire(import.meta.url);
const { chromium, devices } = require('playwright');
const SHOTS = new URL('../.test-state/screenshots/', import.meta.url).pathname;
mkdirSync(SHOTS, { recursive: true });

let w, browser, phoneA, phoneB, a, b;
const errors = [];

before(async () => {
  w = await startWorker();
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

test('Familie anlegen und Mitglied per Link einladen', async () => {
  await a.goto(w.base + '/');
  await a.getByLabel('Name der Familie').fill('Familie Cerny');
  await a.getByLabel('Dein Name').fill('Fabian');
  await a.getByRole('button', { name: 'Familie anlegen' }).click();
  await a.waitForURL(/#\/kalender/);
  await a.getByRole('link', { name: /Familie/ }).click();
  await a.getByRole('heading', { name: 'Mitglieder' }).waitFor();
  await a.screenshot({ path: SHOTS + '1-familie.png' });

  const me = await a.evaluate(() => fetch('/api/me').then((r) => r.json()));
  await b.goto(`${w.base}/#/einladung/${me.family.inviteToken}`);
  await b.getByRole('heading', { name: /Einladung zu „Familie Cerny“/ }).waitFor();
  await b.getByLabel('Dein Name').fill('Lena');
  await b.getByRole('button', { name: 'Farbe #d81b60' }).click();
  await b.screenshot({ path: SHOTS + '1-einladung.png' });
  await b.getByRole('button', { name: 'Beitreten' }).click();
  await b.waitForURL(/#\/kalender/);

  // Handy A sieht Lena ohne Neuladen (Live-Aktualisierung).
  await a.getByText('Lena', { exact: true }).waitFor({ timeout: 8000 });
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
  await b.getByText('Butter', { exact: true }).waitFor({ timeout: 8000 });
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
