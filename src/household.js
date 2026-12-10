// Haushalt: Vorrat und Fristen. Jede Abfrage ist an die Familie der angemeldeten Person gebunden.
import { HttpError, json, readJson, text, newId } from './http.js';
import { requireMember } from './auth.js';
import { bumpRev } from './families.js';
import { isDate, addMonths } from './recurrence.js';

const MAX_PANTRY = 1000;
const MAX_DEADLINES = 500;

function num(v, field, { min = 0, max = 100000, required = true } = {}) {
  if (v === undefined || v === null || v === '') {
    if (required) throw new HttpError(400, `${field} fehlt`);
    return null;
  }
  const n = typeof v === 'string' ? Number(v.replace(',', '.')) : v;
  if (typeof n !== 'number' || !Number.isFinite(n) || n < min || n > max) throw new HttpError(400, `${field}: ungültige Zahl`);
  return Math.round(n * 1000) / 1000;
}
const optDate = (v, field) => {
  if (v === undefined || v === null || v === '') return null;
  if (!isDate(v)) throw new HttpError(400, `${field}: ungültiges Datum`);
  return v;
};

// ---------- Vorrat ----------
function pantryOut(p) {
  return { id: p.id, name: p.name, location: p.location, amount: p.amount, unit: p.unit,
    minAmount: p.min_amount, bestBefore: p.best_before, updatedAt: p.updated_at };
}

function readPantry(body, old = {}) {
  const pick = (k, fallback) => (body[k] !== undefined ? body[k] : fallback);
  return {
    name: text(pick('name', old.name), 'Name', { max: 100 }),
    location: text(pick('location', old.location), 'Ort', { max: 40, required: false }),
    amount: num(pick('amount', old.amount ?? 1), 'Menge'),
    unit: text(pick('unit', old.unit), 'Einheit', { max: 20, required: false }),
    minAmount: num(pick('minAmount', old.min_amount), 'Mindestmenge', { required: false }),
    bestBefore: optDate(pick('bestBefore', old.best_before), 'Haltbar bis'),
  };
}

async function ownPantry(env, me, id) {
  const p = await env.DB.prepare('SELECT * FROM pantry_items WHERE id = ? AND family_id = ?').bind(id, me.family_id).first();
  if (!p) throw new HttpError(404, 'Vorrat nicht gefunden');
  return p;
}

// ---------- Fristen ----------
function deadlineOut(d) {
  return { id: d.id, title: d.title, dueDate: d.due_date, remindDays: d.remind_days, repeatMonths: d.repeat_months,
    memberId: d.member_id, notes: d.notes };
}

async function readDeadline(env, me, body, old = {}) {
  const pick = (k, fallback) => (body[k] !== undefined ? body[k] : fallback);
  const dueDate = pick('dueDate', old.due_date);
  if (!isDate(dueDate)) throw new HttpError(400, 'Ungültiges Datum');
  const memberId = pick('memberId', old.member_id) || null;
  if (memberId) {
    const ok = await env.DB.prepare('SELECT id FROM members WHERE id = ? AND family_id = ?').bind(memberId, me.family_id).first();
    if (!ok) throw new HttpError(400, 'Unbekannte Person');
  }
  const repeat = num(pick('repeatMonths', old.repeat_months), 'Wiederholung', { min: 1, max: 240, required: false });
  return {
    title: text(pick('title', old.title), 'Titel', { max: 100 }),
    dueDate,
    remindDays: num(pick('remindDays', old.remind_days ?? 30), 'Vorwarnzeit', { min: 0, max: 365 }),
    repeatMonths: repeat === null ? null : Math.round(repeat),
    memberId,
    notes: text(pick('notes', old.notes), 'Notizen', { max: 500, required: false }),
  };
}

async function ownDeadline(env, me, id) {
  const d = await env.DB.prepare('SELECT * FROM deadlines WHERE id = ? AND family_id = ?').bind(id, me.family_id).first();
  if (!d) throw new HttpError(404, 'Frist nicht gefunden');
  return d;
}

// Für den Kalender: Fristen in einem Zeitraum.
export async function deadlinesBetween(env, familyId, from, to) {
  const { results } = await env.DB.prepare(
    'SELECT * FROM deadlines WHERE family_id = ? AND due_date >= ? AND due_date <= ? ORDER BY due_date',
  ).bind(familyId, from, to).all();
  return results.map(deadlineOut);
}

export function registerHouseholdRoutes(router) {
  router.on('GET', '/api/pantry', async (req, env) => {
    const me = await requireMember(req, env);
    const { results } = await env.DB.prepare('SELECT * FROM pantry_items WHERE family_id = ? ORDER BY location, name COLLATE NOCASE')
      .bind(me.family_id).all();
    return json({ items: results.map(pantryOut) });
  });

  router.on('POST', '/api/pantry', async (req, env) => {
    const me = await requireMember(req, env);
    const p = readPantry(await readJson(req));
    const n = await env.DB.prepare('SELECT COUNT(*) AS n FROM pantry_items WHERE family_id = ?').bind(me.family_id).first('n');
    if (n >= MAX_PANTRY) throw new HttpError(400, 'Zu viele Einträge');
    const id = newId();
    const now = Date.now();
    await env.DB.batch([
      env.DB.prepare('INSERT INTO pantry_items (id, family_id, name, location, amount, unit, min_amount, best_before, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
        .bind(id, me.family_id, p.name, p.location, p.amount, p.unit, p.minAmount, p.bestBefore, now, now),
      bumpRev(env, me.family_id),
    ]);
    return json({ id }, 201);
  });

  router.on('PATCH', '/api/pantry/:id', async (req, env, { id }) => {
    const me = await requireMember(req, env);
    const old = await ownPantry(env, me, id);
    const body = await readJson(req);
    // „delta“ ändert die Menge relativ (+1 / −1), damit gleichzeitige Tipps nicht verloren gehen.
    if (body.delta !== undefined) {
      const delta = num(body.delta, 'Änderung', { min: -1000, max: 1000 });
      await env.DB.batch([
        env.DB.prepare('UPDATE pantry_items SET amount = MAX(0, amount + ?), updated_at = ? WHERE id = ? AND family_id = ?').bind(delta, Date.now(), id, me.family_id),
        bumpRev(env, me.family_id),
      ]);
    } else {
      const p = readPantry(body, old);
      await env.DB.batch([
        env.DB.prepare('UPDATE pantry_items SET name = ?, location = ?, amount = ?, unit = ?, min_amount = ?, best_before = ?, updated_at = ? WHERE id = ? AND family_id = ?')
          .bind(p.name, p.location, p.amount, p.unit, p.minAmount, p.bestBefore, Date.now(), id, me.family_id),
        bumpRev(env, me.family_id),
      ]);
    }
    return json(pantryOut(await ownPantry(env, me, id)));
  });

  router.on('DELETE', '/api/pantry/:id', async (req, env, { id }) => {
    const me = await requireMember(req, env);
    await ownPantry(env, me, id);
    await env.DB.batch([
      env.DB.prepare('DELETE FROM pantry_items WHERE id = ? AND family_id = ?').bind(id, me.family_id),
      bumpRev(env, me.family_id),
    ]);
    return json({ ok: true });
  });

  router.on('GET', '/api/deadlines', async (req, env) => {
    const me = await requireMember(req, env);
    const { results } = await env.DB.prepare('SELECT * FROM deadlines WHERE family_id = ? ORDER BY due_date').bind(me.family_id).all();
    return json({ deadlines: results.map(deadlineOut) });
  });

  router.on('POST', '/api/deadlines', async (req, env) => {
    const me = await requireMember(req, env);
    const d = await readDeadline(env, me, await readJson(req));
    const n = await env.DB.prepare('SELECT COUNT(*) AS n FROM deadlines WHERE family_id = ?').bind(me.family_id).first('n');
    if (n >= MAX_DEADLINES) throw new HttpError(400, 'Zu viele Fristen');
    const id = newId();
    const now = Date.now();
    await env.DB.batch([
      env.DB.prepare('INSERT INTO deadlines (id, family_id, title, due_date, remind_days, repeat_months, member_id, notes, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
        .bind(id, me.family_id, d.title, d.dueDate, d.remindDays, d.repeatMonths, d.memberId, d.notes, now, now),
      bumpRev(env, me.family_id),
    ]);
    return json({ id }, 201);
  });

  router.on('PATCH', '/api/deadlines/:id', async (req, env, { id }) => {
    const me = await requireMember(req, env);
    const old = await ownDeadline(env, me, id);
    const d = await readDeadline(env, me, await readJson(req), old);
    await env.DB.batch([
      env.DB.prepare('UPDATE deadlines SET title = ?, due_date = ?, remind_days = ?, repeat_months = ?, member_id = ?, notes = ?, updated_at = ? WHERE id = ? AND family_id = ?')
        .bind(d.title, d.dueDate, d.remindDays, d.repeatMonths, d.memberId, d.notes, Date.now(), id, me.family_id),
      bumpRev(env, me.family_id),
    ]);
    return json({ ok: true });
  });

  // Erledigt: wiederkehrende Fristen rücken um das Intervall weiter, einmalige werden entfernt.
  router.on('POST', '/api/deadlines/:id/done', async (req, env, { id }) => {
    const me = await requireMember(req, env);
    const d = await ownDeadline(env, me, id);
    if (d.repeat_months) {
      const next = addMonths(d.due_date, d.repeat_months);
      await env.DB.batch([
        env.DB.prepare('UPDATE deadlines SET due_date = ?, updated_at = ? WHERE id = ?').bind(next, Date.now(), id),
        bumpRev(env, me.family_id),
      ]);
      return json({ next });
    }
    await env.DB.batch([env.DB.prepare('DELETE FROM deadlines WHERE id = ?').bind(id), bumpRev(env, me.family_id)]);
    return json({ next: null });
  });

  router.on('DELETE', '/api/deadlines/:id', async (req, env, { id }) => {
    const me = await requireMember(req, env);
    await ownDeadline(env, me, id);
    await env.DB.batch([env.DB.prepare('DELETE FROM deadlines WHERE id = ? AND family_id = ?').bind(id, me.family_id), bumpRev(env, me.family_id)]);
    return json({ ok: true });
  });
}
