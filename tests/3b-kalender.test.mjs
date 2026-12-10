import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startWorker, Client, makeFamily, creds } from './helpers.mjs';

let w;
before(async () => { w = await startWorker(); });
after(() => w?.stop());

const range = (c, from, to) => c.get(`/api/events?from=${from}&to=${to}`).then((r) => r.data.events);

test('Termin mit Uhrzeit und ganztägig anlegen, Personen zuordnen', async () => {
  const a = await makeFamily(w.base);
  const ben = new Client(w.base);
  await ben.post('/api/join', { ...creds(), token: a.me.family.inviteToken, name: 'Ben', color: '#000000' });
  const benId = (await ben.get('/api/me')).data.me.id;
  const r1 = await a.post('/api/events', {
    title: 'Zahnarzt', startDate: '2026-12-15', startTime: '09:30', endDate: '2026-12-15', endTime: '10:15', memberIds: [benId],
  });
  assert.equal(r1.status, 201);
  const r2 = await a.post('/api/events', { title: 'Urlaub', allDay: true, startDate: '2026-12-14', endDate: '2026-12-20', memberIds: [a.me.me.id, benId] });
  assert.equal(r2.status, 201);
  const evs = await range(ben, '2026-12-01', '2026-12-31');
  assert.deepEqual(evs.map((e) => [e.title, e.allDay, e.startDate, e.startTime]), [
    ['Urlaub', true, '2026-12-14', null],
    ['Zahnarzt', false, '2026-12-15', '09:30'],
  ]);
  assert.deepEqual(evs[1].memberIds, [benId]);
  assert.equal(evs[0].memberIds.length, 2);
  // Mehrtägiger Termin erscheint auch, wenn nur sein Ende im Zeitraum liegt.
  assert.equal((await range(a, '2026-12-20', '2026-12-31')).length, 1);
});

test('Bearbeiten und Löschen', async () => {
  const a = await makeFamily(w.base);
  const { id } = (await a.post('/api/events', { title: 'Elternabend', startDate: '2026-12-10', startTime: '19:00', endTime: '21:00' })).data;
  assert.equal((await a.put('/api/events/' + id, { title: 'Elternabend 3b', startDate: '2026-12-11', startTime: '19:30', endTime: '21:00', notes: 'Raum 12' })).status, 200);
  const s = (await a.get('/api/events/' + id)).data;
  assert.equal(s.title, 'Elternabend 3b');
  assert.equal(s.startDate, '2026-12-11');
  assert.equal(s.notes, 'Raum 12');
  assert.equal((await a.del('/api/events/' + id)).status, 200);
  assert.equal((await a.get('/api/events/' + id)).status, 404);
});

test('Eingaben werden geprüft', async () => {
  const a = await makeFamily(w.base);
  const bad = [
    { title: '', startDate: '2026-12-10', allDay: true },
    { title: 'X', startDate: '2026-02-30', allDay: true },
    { title: 'X', startDate: '2026-12-10', endDate: '2026-12-09', allDay: true },
    { title: 'X', startDate: '2026-12-10', startTime: '25:00' },
    { title: 'X', startDate: '2026-12-10', startTime: '10:00', endTime: '09:00' },
    { title: 'X', startDate: '2026-12-10', allDay: true, repeat: { freq: 'hourly' } },
    { title: 'X', startDate: '2026-12-10', allDay: true, repeat: { freq: 'daily', interval: 0 } },
    { title: 'X', startDate: '2026-12-10', allDay: true, repeat: { freq: 'daily', until: '2026-12-01' } },
    { title: 'X', startDate: '2026-12-10', allDay: true, memberIds: ['gibts-nicht'] },
  ];
  for (const b of bad) assert.equal((await a.post('/api/events', b)).status, 400, JSON.stringify(b));
  assert.equal((await a.get('/api/events?from=2026-01-01&to=2028-01-01')).status, 400);
  // Über Nacht ist erlaubt
  assert.equal((await a.post('/api/events', { title: 'Nachtschicht', startDate: '2026-12-10', startTime: '22:00', endDate: '2026-12-11', endTime: '06:00' })).status, 201);
});

test('Wiederkehrende Termine: nur diesen, diesen und folgende, alle', async () => {
  const a = await makeFamily(w.base);
  const base = { title: 'Fußball', startDate: '2026-12-01', startTime: '17:00', endTime: '18:30', repeat: { freq: 'weekly', interval: 1 } };
  const { id } = (await a.post('/api/events', base)).data;
  let evs = await range(a, '2026-12-01', '2026-12-31');
  assert.deepEqual(evs.map((e) => e.startDate), ['2026-12-01', '2026-12-08', '2026-12-15', '2026-12-22', '2026-12-29']);
  assert.ok(evs.every((e) => e.recurring && e.eventId === id));

  // Nur den 8.12. verschieben
  const r = await a.put(`/api/events/${id}?scope=this&occurrence=2026-12-08`, { ...base, startDate: '2026-12-09', repeat: null, title: 'Fußball (Mi)' });
  assert.equal(r.status, 200);
  assert.notEqual(r.data.id, id);
  evs = await range(a, '2026-12-01', '2026-12-31');
  assert.deepEqual(evs.map((e) => [e.startDate, e.title]), [
    ['2026-12-01', 'Fußball'], ['2026-12-09', 'Fußball (Mi)'], ['2026-12-15', 'Fußball'], ['2026-12-22', 'Fußball'], ['2026-12-29', 'Fußball'],
  ]);

  // Den 15.12. löschen
  assert.equal((await a.del(`/api/events/${id}?scope=this&occurrence=2026-12-15`)).status, 200);
  // Ab 22.12. neue Uhrzeit
  assert.equal((await a.put(`/api/events/${id}?scope=following&occurrence=2026-12-22`, { ...base, startDate: '2026-12-22', startTime: '16:00', endTime: '17:30' })).status, 200);
  evs = await range(a, '2026-12-01', '2027-01-12');
  assert.deepEqual(evs.map((e) => [e.startDate, e.startTime]), [
    ['2026-12-01', '17:00'], ['2026-12-09', '17:00'], ['2026-12-22', '16:00'], ['2026-12-29', '16:00'], ['2027-01-05', '16:00'], ['2027-01-12', '16:00'],
  ]);

  // Ungültiger Einzeltermin
  assert.equal((await a.del(`/api/events/${id}?scope=this&occurrence=2026-12-02`)).status, 400);

  // Alle ab neuer Serie löschen
  const second = evs.find((e) => e.startDate === '2026-12-22').eventId;
  assert.equal((await a.del(`/api/events/${second}?scope=following&occurrence=2027-01-05`)).status, 200);
  evs = await range(a, '2026-12-20', '2027-01-31');
  assert.deepEqual(evs.map((e) => e.startDate), ['2026-12-22', '2026-12-29']);
});

test('Serie „alle“ aus einem Einzeltermin heraus verschieben', async () => {
  const a = await makeFamily(w.base);
  const { id } = (await a.post('/api/events', { title: 'Müll', allDay: true, startDate: '2026-12-02', repeat: { freq: 'weekly' } })).data;
  // Vom Termin am 16.12. aus auf Donnerstag (17.12.) verschieben → ganze Serie um einen Tag
  await a.put(`/api/events/${id}?scope=all&occurrence=2026-12-16`, { title: 'Müll', allDay: true, startDate: '2026-12-17', repeat: { freq: 'weekly' } });
  assert.equal((await a.get('/api/events/' + id)).data.startDate, '2026-12-03');
});

test('Geburtstag jährlich', async () => {
  const a = await makeFamily(w.base);
  await a.post('/api/events', { title: 'Geburtstag Oma', allDay: true, startDate: '1950-03-14', repeat: { freq: 'yearly' } });
  const evs = await range(a, '2027-03-01', '2027-03-31');
  assert.deepEqual(evs.map((e) => e.startDate), ['2027-03-14']);
});

test('Austritt eines Mitglieds entfernt nur seine Zuordnung', async () => {
  const a = await makeFamily(w.base);
  const ben = new Client(w.base);
  await ben.post('/api/join', { ...creds(), token: a.me.family.inviteToken, name: 'Ben', color: '#000000' });
  const benId = (await ben.get('/api/me')).data.me.id;
  const { id } = (await a.post('/api/events', { title: 'Kino', allDay: true, startDate: '2026-12-20', memberIds: [benId, a.me.me.id] })).data;
  await ben.del('/api/me');
  assert.deepEqual((await a.get('/api/events/' + id)).data.memberIds, [a.me.me.id]);
});

test('Familien sind getrennt: keine fremden Termine', async () => {
  const a = await makeFamily(w.base, 'A');
  const b = await makeFamily(w.base, 'B');
  const { id } = (await a.post('/api/events', { title: 'Privat', allDay: true, startDate: '2026-12-24', repeat: { freq: 'yearly' } })).data;
  const aRev = (await a.get('/api/rev')).data.rev;
  assert.deepEqual(await range(b, '2026-12-01', '2026-12-31'), []);
  assert.equal((await b.get('/api/events/' + id)).status, 404);
  assert.equal((await b.put('/api/events/' + id, { title: 'gehackt', allDay: true, startDate: '2026-12-24' })).status, 404);
  assert.equal((await b.del('/api/events/' + id)).status, 404);
  assert.equal((await b.del(`/api/events/${id}?scope=this&occurrence=2026-12-24`)).status, 404);
  // Fremde Person kann nicht zugeordnet werden
  assert.equal((await b.post('/api/events', { title: 'X', allDay: true, startDate: '2026-12-24', memberIds: [a.me.me.id] })).status, 400);
  assert.equal((await range(a, '2026-12-24', '2026-12-24'))[0].title, 'Privat');
  assert.equal((await a.get('/api/rev')).data.rev, aRev);
  assert.equal((await new Client(w.base).get('/api/events?from=2026-12-01&to=2026-12-31')).status, 401);
});
