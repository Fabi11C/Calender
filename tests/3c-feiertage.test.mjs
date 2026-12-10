// Feiertage: Berechnung gegen offizielle Daten prüfen (Stand OpenHolidays, Bayern 2026).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { easterSunday, holidaysOfYear, holidaysBetween } from '../src/holidays.js';

test('Ostersonntag in verschiedenen Jahren', () => {
  assert.equal(easterSunday(2024), '2024-03-31');
  assert.equal(easterSunday(2025), '2025-04-20');
  assert.equal(easterSunday(2026), '2026-04-05');
  assert.equal(easterSunday(2027), '2027-03-28');
  assert.equal(easterSunday(2038), '2038-04-25');
  assert.equal(easterSunday(2285), '2285-03-22');
});

test('Gesetzliche Feiertage Bayern 2026 stimmen mit offiziellen Daten überein', () => {
  const official = JSON.parse(readFileSync(new URL('./fixtures/feiertage-by-2026.json', import.meta.url)))
    .filter((h) => h.name !== 'Friedensfest'); // nur in Augsburg
  const ours = holidaysOfYear(2026).filter((h) => h.type === 'holiday');
  assert.deepEqual(ours.map((h) => h.date), official.map((h) => h.date));
});

test('Besondere Tage 2026', () => {
  const by = Object.fromEntries(holidaysOfYear(2026).map((h) => [h.name, h.date]));
  assert.equal(by.Muttertag, '2026-05-10');
  assert.equal(by.Rosenmontag, '2026-02-16');
  assert.equal(by['1. Advent'], '2026-11-29');
  assert.equal(by['4. Advent'], '2026-12-20');
  assert.equal(by['Beginn der Sommerzeit (Uhr 1 Stunde vor)'], '2026-03-29');
  assert.equal(by['Ende der Sommerzeit (Uhr 1 Stunde zurück)'], '2026-10-25');
  // 2022: 24.12. war ein Samstag → 4. Advent am 18.12.; 2023: 24.12. Sonntag → 4. Advent = Heiligabend
  assert.equal(Object.fromEntries(holidaysOfYear(2022).map((h) => [h.name, h.date]))['4. Advent'], '2022-12-18');
  assert.equal(Object.fromEntries(holidaysOfYear(2023).map((h) => [h.name, h.date]))['4. Advent'], '2023-12-24');
});

test('Zeitraum über den Jahreswechsel', () => {
  const r = holidaysBetween('2026-12-20', '2027-01-07').map((h) => h.name);
  assert.deepEqual(r, ['4. Advent', 'Heiligabend', '1. Weihnachtsfeiertag', '2. Weihnachtsfeiertag', 'Silvester', 'Neujahr', 'Heilige Drei Könige']);
});
