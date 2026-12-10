// Schulferien: Abruf von OpenHolidays (nachgebaut), Zwischenspeicher, Feiertage im selben Aufruf.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startWorker, startMockServer, Client, makeFamily } from './helpers.mjs';

const calls = [];
let fail = false;
let mock;
before(async () => {
  mock = await startMockServer((req, res) => {
    const url = new URL(req.url, 'http://x');
    calls.push({ path: url.pathname, q: Object.fromEntries(url.searchParams) });
    if (fail) return res.writeHead(500).end('{}');
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify([
      { id: 'a', startDate: '2026-12-24', endDate: '2027-01-08', type: 'School', name: [{ language: 'DE', text: 'Weihnachtsferien' }], nationwide: false },
      { id: 'b', startDate: '2027-02-08', endDate: '2027-02-12', type: 'School', name: [{ language: 'DE', text: 'Frühjahrsferien' }], nationwide: false },
      { id: 'c', startDate: 'kaputt', endDate: '2027-02-12', name: [{ language: 'DE', text: 'Fehlerhaft' }] },
    ]));
  });
});
after(() => mock?.close());

test('Feiertage und Schulferien für einen Zeitraum, Abruf nur einmal pro Woche', async () => {
  const w = await startWorker({ vars: { SCHOOL_HOLIDAYS_API: mock.url } });
  try {
    calls.length = 0;
    const a = await makeFamily(w.base);
    const r = await a.get('/api/calendar-extras?from=2026-12-20&to=2027-01-10');
    assert.equal(r.status, 200);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].path, '/SchoolHolidays');
    assert.equal(calls[0].q.subdivisionCode, 'DE-BY');
    assert.deepEqual(r.data.schoolHolidays, [{ start: '2026-12-24', end: '2027-01-08', name: 'Weihnachtsferien' }]);
    assert.ok(r.data.holidays.some((h) => h.name === 'Heiligabend' && h.type === 'special'));
    assert.ok(r.data.holidays.some((h) => h.name === 'Neujahr' && h.type === 'holiday'));
    assert.equal(r.data.schoolHolidaysSource.license, 'ODbL');
    // Weitere Aufrufe und Cron am selben Tag: kein neuer Abruf
    await a.get('/api/calendar-extras?from=2027-02-01&to=2027-02-28');
    await fetch(w.base + '/cdn-cgi/handler/scheduled?cron=30+3+*+*+*');
    await new Promise((res) => setTimeout(res, 800));
    assert.equal(calls.length, 1);
    assert.equal((await a.get('/api/calendar-extras?from=2027-02-01&to=2027-02-28')).data.schoolHolidays[0].name, 'Frühjahrsferien');
    // Ungültige Zeiträume, ohne Anmeldung
    assert.equal((await a.get('/api/calendar-extras?from=2027-01-01&to=2026-01-01')).status, 400);
    assert.equal((await a.get('/api/calendar-extras?from=2026-01-01&to=2028-12-31')).status, 400);
    assert.equal((await new Client(w.base).get('/api/calendar-extras?from=2026-12-01&to=2026-12-31')).status, 401);
  } finally { w.stop(); }
});

test('Ausfall der Quelle: Feiertage gibt es trotzdem', async () => {
  fail = true;
  const w = await startWorker({ vars: { SCHOOL_HOLIDAYS_API: mock.url } });
  try {
    const a = await makeFamily(w.base);
    const r = await a.get('/api/calendar-extras?from=2026-12-01&to=2026-12-31');
    assert.equal(r.status, 200);
    assert.deepEqual(r.data.schoolHolidays, []);
    assert.match(r.data.schoolHolidaysSource.error, /HTTP 500/);
    assert.ok(r.data.holidays.length > 5);
  } finally { fail = false; w.stop(); }
});
