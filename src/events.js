// Termine: anlegen, ändern, löschen, wiederkehrend; immer an die eigene Familie gebunden.
import { HttpError, json, readJson, text, newId } from './http.js';
import { requireMember } from './auth.js';
import { bumpRev } from './families.js';
import { isDate, isTime, addDays, toDays, occurrences, isOccurrence } from './recurrence.js';

const FREQS = ['daily', 'weekly', 'monthly', 'yearly'];
const MAX_EVENTS = 5000;
const MAX_RANGE_DAYS = 400;

async function parseEvent(req, env, me) {
  const b = await readJson(req);
  const title = text(b.title, 'Titel', { max: 100 });
  const notes = text(b.notes, 'Notizen', { max: 1000, required: false });
  const allDay = b.allDay === true;
  if (!isDate(b.startDate)) throw new HttpError(400, 'Ungültiges Startdatum');
  const startDate = b.startDate;
  const endDate = b.endDate === undefined || b.endDate === null || b.endDate === '' ? startDate : b.endDate;
  if (!isDate(endDate)) throw new HttpError(400, 'Ungültiges Enddatum');
  if (endDate < startDate) throw new HttpError(400, 'Das Ende liegt vor dem Beginn');
  let startTime = null;
  let endTime = null;
  if (!allDay) {
    if (!isTime(b.startTime)) throw new HttpError(400, 'Ungültige Startzeit');
    endTime = b.endTime === undefined || b.endTime === null || b.endTime === '' ? b.startTime : b.endTime;
    if (!isTime(endTime)) throw new HttpError(400, 'Ungültige Endzeit');
    startTime = b.startTime;
    if (endDate === startDate && endTime < startTime) throw new HttpError(400, 'Das Ende liegt vor dem Beginn');
  }
  let freq = null;
  let interval = 1;
  let until = null;
  if (b.repeat) {
    if (typeof b.repeat !== 'object') throw new HttpError(400, 'Ungültige Wiederholung');
    if (!FREQS.includes(b.repeat.freq)) throw new HttpError(400, 'Ungültige Wiederholung');
    freq = b.repeat.freq;
    interval = b.repeat.interval ?? 1;
    if (!Number.isInteger(interval) || interval < 1 || interval > 99) throw new HttpError(400, 'Ungültiger Abstand');
    if (b.repeat.until) {
      if (!isDate(b.repeat.until)) throw new HttpError(400, 'Ungültiges Ende der Wiederholung');
      if (b.repeat.until < startDate) throw new HttpError(400, 'Die Wiederholung endet vor dem ersten Termin');
      until = b.repeat.until;
    }
  }
  const memberIds = b.memberIds ?? [];
  if (!Array.isArray(memberIds) || memberIds.length > 30 || memberIds.some((x) => typeof x !== 'string')) {
    throw new HttpError(400, 'Ungültige Personen');
  }
  const unique = [...new Set(memberIds)];
  if (unique.length) {
    const { results } = await env.DB.prepare('SELECT id FROM members WHERE family_id = ?').bind(me.family_id).all();
    const valid = new Set(results.map((r) => r.id));
    if (unique.some((id) => !valid.has(id))) throw new HttpError(400, 'Unbekannte Person');
  }
  return { title, notes, allDay, startDate, startTime, endDate, endTime, freq, interval, until, memberIds: unique };
}

function insertStatements(env, familyId, e, id = newId()) {
  const now = Date.now();
  return {
    id,
    stmts: [
      env.DB.prepare(
        `INSERT INTO events (id, family_id, title, notes, all_day, start_date, start_time, end_date, end_time, freq, interval, until, exdates, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '[]', ?, ?)`,
      ).bind(id, familyId, e.title, e.notes, e.allDay ? 1 : 0, e.startDate, e.startTime, e.endDate, e.endTime,
        e.freq, e.interval, e.until, now, now),
      ...e.memberIds.map((m) => env.DB.prepare('INSERT INTO event_members (event_id, member_id) VALUES (?, ?)').bind(id, m)),
    ],
  };
}

function updateStatements(env, familyId, id, e) {
  return [
    env.DB.prepare(
      `UPDATE events SET title = ?, notes = ?, all_day = ?, start_date = ?, start_time = ?, end_date = ?, end_time = ?,
              freq = ?, interval = ?, until = ?, updated_at = ? WHERE id = ? AND family_id = ?`,
    ).bind(e.title, e.notes, e.allDay ? 1 : 0, e.startDate, e.startTime, e.endDate, e.endTime, e.freq, e.interval, e.until,
      Date.now(), id, familyId),
    env.DB.prepare('DELETE FROM event_members WHERE event_id = ?').bind(id),
    ...e.memberIds.map((m) => env.DB.prepare('INSERT INTO event_members (event_id, member_id) VALUES (?, ?)').bind(id, m)),
  ];
}

async function ownEvent(env, me, id) {
  const ev = await env.DB.prepare('SELECT * FROM events WHERE id = ? AND family_id = ?').bind(id, me.family_id).first();
  if (!ev) throw new HttpError(404, 'Termin nicht gefunden');
  ev.exdates = JSON.parse(ev.exdates || '[]');
  return ev;
}

function seriesOut(ev, memberIds) {
  return {
    id: ev.id, title: ev.title, notes: ev.notes, allDay: !!ev.all_day,
    startDate: ev.start_date, startTime: ev.start_time, endDate: ev.end_date, endTime: ev.end_time,
    repeat: ev.freq ? { freq: ev.freq, interval: ev.interval, until: ev.until } : null,
    memberIds,
  };
}

// Welche Serie ist betroffen und für welchen Einzeltermin? scope: all | this | following
function readScope(url, ev) {
  const scope = url.searchParams.get('scope') || 'all';
  if (!['all', 'this', 'following'].includes(scope)) throw new HttpError(400, 'Ungültiger Bereich');
  if (scope === 'all' || !ev.freq) return { scope: 'all', occurrence: url.searchParams.get('occurrence') };
  const occurrence = url.searchParams.get('occurrence');
  if (!isDate(occurrence) || !isOccurrence(ev, occurrence)) throw new HttpError(400, 'Diesen Einzeltermin gibt es nicht');
  if (scope === 'following' && occurrence === ev.start_date) return { scope: 'all', occurrence };
  return { scope, occurrence };
}

export function registerEventRoutes(router) {
  router.on('GET', '/api/events', async (req, env, _p, _ctx, url) => {
    const me = await requireMember(req, env);
    const from = url.searchParams.get('from');
    const to = url.searchParams.get('to');
    if (!isDate(from) || !isDate(to) || to < from) throw new HttpError(400, 'Ungültiger Zeitraum');
    if (toDays(to) - toDays(from) > MAX_RANGE_DAYS) throw new HttpError(400, 'Zeitraum zu groß');
    const { results: rows } = await env.DB.prepare(
      `SELECT * FROM events WHERE family_id = ?1 AND start_date <= ?2
         AND ((freq IS NULL AND end_date >= ?3) OR (freq IS NOT NULL AND (until IS NULL OR until >= ?4)))`,
    ).bind(me.family_id, to, from, addDays(from, -MAX_RANGE_DAYS)).all();
    const { results: links } = await env.DB.prepare(
      `SELECT em.event_id, em.member_id FROM event_members em JOIN events e ON e.id = em.event_id
        WHERE e.family_id = ? AND e.start_date <= ?`,
    ).bind(me.family_id, to).all();
    const membersOf = {};
    for (const l of links) (membersOf[l.event_id] ||= []).push(l.member_id);

    const out = [];
    for (const ev of rows) {
      ev.exdates = JSON.parse(ev.exdates || '[]');
      const span = toDays(ev.end_date) - toDays(ev.start_date);
      for (const occ of occurrences(ev, from, to)) {
        out.push({
          id: `${ev.id}:${occ}`, eventId: ev.id, occurrence: occ,
          title: ev.title, notes: ev.notes, allDay: !!ev.all_day,
          startDate: occ, startTime: ev.start_time, endDate: addDays(occ, span), endTime: ev.end_time,
          recurring: !!ev.freq, memberIds: membersOf[ev.id] || [],
        });
      }
    }
    out.sort((a, b) => a.startDate.localeCompare(b.startDate)
      || (b.allDay - a.allDay)
      || (a.startTime || '').localeCompare(b.startTime || '')
      || a.title.localeCompare(b.title, 'de'));
    return json({ events: out });
  });

  router.on('GET', '/api/events/:id', async (req, env, { id }) => {
    const me = await requireMember(req, env);
    const ev = await ownEvent(env, me, id);
    const { results } = await env.DB.prepare('SELECT member_id FROM event_members WHERE event_id = ?').bind(id).all();
    return json(seriesOut(ev, results.map((r) => r.member_id)));
  });

  router.on('POST', '/api/events', async (req, env) => {
    const me = await requireMember(req, env);
    const e = await parseEvent(req, env, me);
    const n = await env.DB.prepare('SELECT COUNT(*) AS n FROM events WHERE family_id = ?').bind(me.family_id).first('n');
    if (n >= MAX_EVENTS) throw new HttpError(400, 'Zu viele Termine');
    const { id, stmts } = insertStatements(env, me.family_id, e);
    await env.DB.batch([...stmts, bumpRev(env, me.family_id)]);
    return json({ id }, 201);
  });

  router.on('PUT', '/api/events/:id', async (req, env, { id }, _ctx, url) => {
    const me = await requireMember(req, env);
    const ev = await ownEvent(env, me, id);
    const e = await parseEvent(req, env, me);
    const { scope, occurrence } = readScope(url, ev);
    const stmts = [];
    let newId_ = id;
    if (scope === 'this') {
      // Einzeltermin aus der Serie lösen und als eigenen Termin speichern.
      stmts.push(env.DB.prepare('UPDATE events SET exdates = ?, updated_at = ? WHERE id = ?')
        .bind(JSON.stringify([...ev.exdates, occurrence]), Date.now(), id));
      const ins = insertStatements(env, me.family_id, { ...e, freq: null, interval: 1, until: null });
      stmts.push(...ins.stmts);
      newId_ = ins.id;
    } else if (scope === 'following') {
      // Alte Serie endet am Vortag, ab hier gilt eine neue Serie.
      stmts.push(env.DB.prepare('UPDATE events SET until = ?, updated_at = ? WHERE id = ?')
        .bind(addDays(occurrence, -1), Date.now(), id));
      const ins = insertStatements(env, me.family_id, e);
      stmts.push(...ins.stmts);
      newId_ = ins.id;
    } else {
      if (ev.freq && occurrence && isDate(occurrence) && e.freq) {
        // Aus einem Einzeltermin heraus „alle“ bearbeitet: Verschiebung auf den Serienbeginn übertragen.
        const shift = toDays(e.startDate) - toDays(occurrence);
        const span = toDays(e.endDate) - toDays(e.startDate);
        e.startDate = addDays(ev.start_date, shift);
        e.endDate = addDays(e.startDate, span);
        if (e.until && e.until < e.startDate) e.until = e.startDate;
      }
      stmts.push(...updateStatements(env, me.family_id, id, e));
      if (!e.freq) stmts.push(env.DB.prepare("UPDATE events SET exdates = '[]' WHERE id = ?").bind(id));
    }
    await env.DB.batch([...stmts, bumpRev(env, me.family_id)]);
    return json({ id: newId_ });
  });

  router.on('DELETE', '/api/events/:id', async (req, env, { id }, _ctx, url) => {
    const me = await requireMember(req, env);
    const ev = await ownEvent(env, me, id);
    const { scope, occurrence } = readScope(url, ev);
    let stmt;
    if (scope === 'this') {
      stmt = env.DB.prepare('UPDATE events SET exdates = ?, updated_at = ? WHERE id = ?')
        .bind(JSON.stringify([...ev.exdates, occurrence]), Date.now(), id);
    } else if (scope === 'following') {
      stmt = env.DB.prepare('UPDATE events SET until = ?, updated_at = ? WHERE id = ?').bind(addDays(occurrence, -1), Date.now(), id);
    } else {
      stmt = env.DB.prepare('DELETE FROM events WHERE id = ? AND family_id = ?').bind(id, me.family_id);
    }
    await env.DB.batch([stmt, bumpRev(env, me.family_id)]);
    return json({ ok: true });
  });
}
