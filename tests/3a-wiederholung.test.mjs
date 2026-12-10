// Reine Logiktests für wiederkehrende Termine (ohne Server).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { occurrences, isDate, isTime, isOccurrence } from '../src/recurrence.js';

const ev = (o) => ({ start_date: '2026-01-01', end_date: '2026-01-01', freq: null, interval: 1, until: null, exdates: [], ...o });

test('Datum und Uhrzeit prüfen', () => {
  assert.ok(isDate('2028-02-29'));
  assert.ok(!isDate('2027-02-29'));
  assert.ok(!isDate('2026-13-01'));
  assert.ok(!isDate('26-1-1'));
  assert.ok(isTime('00:00') && isTime('23:59'));
  assert.ok(!isTime('24:00') && !isTime('9:00'));
});

test('Einzeltermin und mehrtägiger Termin', () => {
  assert.deepEqual(occurrences(ev({}), '2026-01-01', '2026-01-31'), ['2026-01-01']);
  assert.deepEqual(occurrences(ev({}), '2026-01-02', '2026-01-31'), []);
  const urlaub = ev({ start_date: '2026-07-28', end_date: '2026-08-08' });
  assert.deepEqual(occurrences(urlaub, '2026-08-01', '2026-08-31'), ['2026-07-28']);
});

test('Täglich, wöchentlich, alle 2 Wochen', () => {
  assert.deepEqual(occurrences(ev({ freq: 'daily' }), '2026-01-30', '2026-02-02'),
    ['2026-01-30', '2026-01-31', '2026-02-01', '2026-02-02']);
  assert.deepEqual(occurrences(ev({ start_date: '2026-03-02', end_date: '2026-03-02', freq: 'weekly' }), '2026-03-01', '2026-03-31'),
    ['2026-03-02', '2026-03-09', '2026-03-16', '2026-03-23', '2026-03-30']);
  assert.deepEqual(occurrences(ev({ start_date: '2026-03-02', end_date: '2026-03-02', freq: 'weekly', interval: 2 }), '2026-03-01', '2026-03-31'),
    ['2026-03-02', '2026-03-16', '2026-03-30']);
});

test('Zeitumstellung verschiebt nichts', () => {
  const w = ev({ start_date: '2026-03-23', end_date: '2026-03-23', freq: 'weekly' });
  assert.deepEqual(occurrences(w, '2026-03-28', '2026-04-07'), ['2026-03-30', '2026-04-06']);
  assert.deepEqual(occurrences(w, '2026-10-20', '2026-11-03'), ['2026-10-26', '2026-11-02']);
});

test('Monatlich am 31. überspringt kurze Monate', () => {
  const m = ev({ start_date: '2026-01-31', end_date: '2026-01-31', freq: 'monthly' });
  assert.deepEqual(occurrences(m, '2026-01-01', '2026-08-31'),
    ['2026-01-31', '2026-03-31', '2026-05-31', '2026-07-31', '2026-08-31']);
});

test('Jährlich (Geburtstag) und 29. Februar', () => {
  const g = ev({ start_date: '1990-05-17', end_date: '1990-05-17', freq: 'yearly' });
  assert.deepEqual(occurrences(g, '2026-01-01', '2027-12-31'), ['2026-05-17', '2027-05-17']);
  const s = ev({ start_date: '2024-02-29', end_date: '2024-02-29', freq: 'yearly' });
  assert.deepEqual(occurrences(s, '2025-01-01', '2028-12-31'), ['2028-02-29']);
});

test('Ende der Serie und Ausnahmen', () => {
  const d = ev({ freq: 'daily', until: '2026-01-03', exdates: ['2026-01-02'] });
  assert.deepEqual(occurrences(d, '2025-12-01', '2026-12-31'), ['2026-01-01', '2026-01-03']);
  assert.ok(isOccurrence(d, '2026-01-03'));
  assert.ok(!isOccurrence(d, '2026-01-02'));
  assert.ok(!isOccurrence(d, '2026-01-04'));
});

test('Mehrtägige Serie ragt in den Zeitraum hinein', () => {
  const wochenende = ev({ start_date: '2026-01-02', end_date: '2026-01-04', freq: 'weekly' });
  assert.deepEqual(occurrences(wochenende, '2026-01-11', '2026-01-11'), ['2026-01-09']);
});

test('Alte tägliche Serie ist schnell (kein Durchzählen ab Beginn)', () => {
  const t0 = performance.now();
  const d = ev({ start_date: '1950-01-01', end_date: '1950-01-01', freq: 'daily' });
  assert.equal(occurrences(d, '2026-01-01', '2026-01-31').length, 31);
  assert.ok(performance.now() - t0 < 50);
});
