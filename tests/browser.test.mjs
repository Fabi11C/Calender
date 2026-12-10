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
