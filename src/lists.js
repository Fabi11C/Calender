// Einkaufslisten und Artikel. Jede Abfrage ist an die family_id der angemeldeten Person gebunden.
import { HttpError, json, readJson, text, newId } from './http.js';
import { requireMember } from './auth.js';
import { bumpRev } from './families.js';

const MAX_LISTS = 50;
const MAX_ITEMS = 500;
const MAX_HISTORY = 500;

const historyKey = (name) => name.toLocaleLowerCase('de-DE').replace(/\s+/g, ' ').trim();

// Merkt sich den Artikel für Vorschläge (zählt, wie oft er eingetragen wurde).
function rememberItem(env, familyId, name, quantity, now) {
  return env.DB.prepare(
    `INSERT INTO item_history (family_id, key, name, quantity, uses, last_used) VALUES (?, ?, ?, ?, 1, ?)
     ON CONFLICT (family_id, key) DO UPDATE SET name = excluded.name, quantity = excluded.quantity,
       uses = item_history.uses + 1, last_used = excluded.last_used`,
  ).bind(familyId, historyKey(name), name, quantity, now);
}

// Verlauf begrenzen: nur die 500 zuletzt benutzten Artikel behalten.
function pruneHistory(env, familyId) {
  return env.DB.prepare(
    `DELETE FROM item_history WHERE family_id = ?1 AND key NOT IN
       (SELECT key FROM item_history WHERE family_id = ?1 ORDER BY last_used DESC LIMIT ${MAX_HISTORY})`,
  ).bind(familyId);
}

async function ownList(env, me, id) {
  const list = await env.DB.prepare('SELECT id, name FROM shopping_lists WHERE id = ? AND family_id = ?')
    .bind(id, me.family_id).first();
  if (!list) throw new HttpError(404, 'Liste nicht gefunden');
  return list;
}

// Kennung vom Gerät (Offline-Modus): gleiche Kennung = derselbe Artikel, auch wenn er zweimal gesendet wird.
function clientId(v) {
  if (v === undefined || v === null || v === '') return null;
  if (typeof v !== 'string' || !/^[\w-]{8,64}$/.test(v)) throw new HttpError(400, 'Ungültige Kennung');
  return v;
}

function itemOut(i) {
  return { id: i.id, listId: i.list_id, name: i.name, quantity: i.quantity, checked: !!i.checked, updatedAt: i.updated_at, clientId: i.client_id || null };
}

export function createDefaultList(env, familyId) {
  return env.DB.prepare('INSERT INTO shopping_lists (id, family_id, name, created_at) VALUES (?, ?, ?, ?)')
    .bind(newId(), familyId, 'Einkaufsliste', Date.now());
}

// Optionaler Haken, damit Schritt 4 (Angebote) Artikel mit Angeboten anreichern kann.
let enrichItems = async (env, items, _markets) => items;
export function setItemEnricher(fn) { enrichItems = fn; }

export function registerListRoutes(router) {
  router.on('GET', '/api/lists', async (req, env) => {
    const me = await requireMember(req, env);
    const { results } = await env.DB.prepare(
      `SELECT l.id, l.name,
              COUNT(i.id) AS total,
              COALESCE(SUM(CASE WHEN i.checked = 0 THEN 1 ELSE 0 END), 0) AS open
         FROM shopping_lists l LEFT JOIN shopping_items i ON i.list_id = l.id
        WHERE l.family_id = ?
        GROUP BY l.id ORDER BY l.created_at`,
    ).bind(me.family_id).all();
    return json({ lists: results });
  });

  router.on('POST', '/api/lists', async (req, env) => {
    const me = await requireMember(req, env);
    const name = text((await readJson(req)).name, 'Name', { max: 60 });
    const count = await env.DB.prepare('SELECT COUNT(*) AS n FROM shopping_lists WHERE family_id = ?').bind(me.family_id).first('n');
    if (count >= MAX_LISTS) throw new HttpError(400, 'Zu viele Listen');
    const id = newId();
    await env.DB.batch([
      env.DB.prepare('INSERT INTO shopping_lists (id, family_id, name, created_at) VALUES (?, ?, ?, ?)').bind(id, me.family_id, name, Date.now()),
      bumpRev(env, me.family_id),
    ]);
    return json({ id, name }, 201);
  });

  router.on('PATCH', '/api/lists/:id', async (req, env, { id }) => {
    const me = await requireMember(req, env);
    await ownList(env, me, id);
    const name = text((await readJson(req)).name, 'Name', { max: 60 });
    await env.DB.batch([
      env.DB.prepare('UPDATE shopping_lists SET name = ? WHERE id = ? AND family_id = ?').bind(name, id, me.family_id),
      bumpRev(env, me.family_id),
    ]);
    return json({ ok: true });
  });

  router.on('DELETE', '/api/lists/:id', async (req, env, { id }) => {
    const me = await requireMember(req, env);
    await ownList(env, me, id);
    await env.DB.batch([
      env.DB.prepare('DELETE FROM shopping_lists WHERE id = ? AND family_id = ?').bind(id, me.family_id),
      bumpRev(env, me.family_id),
    ]);
    return json({ ok: true });
  });

  router.on('GET', '/api/lists/:id/items', async (req, env, { id }, _ctx, url) => {
    const me = await requireMember(req, env);
    const list = await ownList(env, me, id);
    const { results } = await env.DB.prepare(
      'SELECT * FROM shopping_items WHERE list_id = ? AND family_id = ? ORDER BY checked, created_at',
    ).bind(id, me.family_id).all();
    const rev = await env.DB.prepare('SELECT rev FROM families WHERE id = ?').bind(me.family_id).first('rev');
    // ?markets=aldi_sued,denns: Angebots-Hinweise nur für die gewählten Märkte
    const markets = (url.searchParams.get('markets') || '').split(',').filter((m) => /^[a-z_]{2,30}$/.test(m)).slice(0, 10);
    const items = await enrichItems(env, results.map(itemOut), markets);
    return json({ list, items, rev });
  });

  router.on('POST', '/api/lists/:id/items', async (req, env, { id }) => {
    const me = await requireMember(req, env);
    await ownList(env, me, id);
    const body = await readJson(req);
    const name = text(body.name, 'Artikel', { max: 100 });
    const quantity = text(body.quantity, 'Menge', { max: 30, required: false });
    const cid = clientId(body.clientId);
    if (cid) {
      const existing = await env.DB.prepare('SELECT * FROM shopping_items WHERE family_id = ? AND client_id = ?').bind(me.family_id, cid).first();
      if (existing) return json(itemOut(existing), 200);
    }
    const count = await env.DB.prepare('SELECT COUNT(*) AS n FROM shopping_items WHERE list_id = ?').bind(id).first('n');
    if (count >= MAX_ITEMS) throw new HttpError(400, 'Die Liste ist voll');
    const now = Date.now();
    const item = { id: newId(), list_id: id, name, quantity, checked: 0, updated_at: now, client_id: cid };
    await env.DB.batch([
      env.DB.prepare('INSERT INTO shopping_items (id, list_id, family_id, name, quantity, checked, created_at, updated_at, client_id) VALUES (?, ?, ?, ?, ?, 0, ?, ?, ?)')
        .bind(item.id, id, me.family_id, name, quantity, now, now, cid),
      rememberItem(env, me.family_id, name, quantity, now),
      bumpRev(env, me.family_id),
    ]);
    return json(itemOut(item), 201);
  });

  // Mehrere Artikel auf einmal (z. B. „Milch, 2 Butter, Brot“, in der App zerlegt).
  router.on('POST', '/api/lists/:id/items/bulk', async (req, env, { id }) => {
    const me = await requireMember(req, env);
    await ownList(env, me, id);
    const body = await readJson(req);
    if (!Array.isArray(body.items) || !body.items.length || body.items.length > 50) throw new HttpError(400, '1 bis 50 Artikel erwartet');
    let parsed = body.items.map((it) => ({
      name: text(it?.name, 'Artikel', { max: 100 }),
      quantity: text(it?.quantity, 'Menge', { max: 30, required: false }),
      clientId: clientId(it?.clientId),
    }));
    // Bereits angekommene Artikel (gleiche Kennung) nicht noch einmal anlegen.
    const cids = parsed.map((p) => p.clientId).filter(Boolean);
    if (cids.length) {
      const { results } = await env.DB.prepare(
        `SELECT client_id FROM shopping_items WHERE family_id = ? AND client_id IN (${cids.map(() => '?').join(',')})`,
      ).bind(me.family_id, ...cids).all();
      const seen = new Set(results.map((r) => r.client_id));
      parsed = parsed.filter((p) => !p.clientId || !seen.has(p.clientId));
      if (!parsed.length) return json({ items: [] }, 200);
    }
    const count = await env.DB.prepare('SELECT COUNT(*) AS n FROM shopping_items WHERE list_id = ?').bind(id).first('n');
    if (count + parsed.length > MAX_ITEMS) throw new HttpError(400, 'Die Liste ist voll');
    const now = Date.now();
    const created = parsed.map((p, i) => ({ id: newId(), list_id: id, name: p.name, quantity: p.quantity, checked: 0, updated_at: now + i, client_id: p.clientId }));
    await env.DB.batch([
      ...created.flatMap((c) => [
        env.DB.prepare('INSERT INTO shopping_items (id, list_id, family_id, name, quantity, checked, created_at, updated_at, client_id) VALUES (?, ?, ?, ?, ?, 0, ?, ?, ?)')
          .bind(c.id, id, me.family_id, c.name, c.quantity, c.updated_at, c.updated_at, c.client_id),
        rememberItem(env, me.family_id, c.name, c.quantity, c.updated_at),
      ]),
      pruneHistory(env, me.family_id),
      bumpRev(env, me.family_id),
    ]);
    return json({ items: created.map(itemOut) }, 201);
  });

  // Vorschläge: bisher eingetragene Artikel der Familie, häufige und kürzlich benutzte zuerst.
  router.on('GET', '/api/items/suggestions', async (req, env) => {
    const me = await requireMember(req, env);
    const { results } = await env.DB.prepare(
      'SELECT key, name, quantity, uses, last_used FROM item_history WHERE family_id = ? ORDER BY uses DESC, last_used DESC LIMIT 300',
    ).bind(me.family_id).all();
    return json({ suggestions: results.map((r) => ({ key: r.key, name: r.name, quantity: r.quantity, uses: r.uses, lastUsed: r.last_used })) });
  });

  // Einen Vorschlag vergessen (z. B. Tippfehler).
  router.on('DELETE', '/api/items/suggestions/:key', async (req, env, { key }) => {
    const me = await requireMember(req, env);
    await env.DB.prepare('DELETE FROM item_history WHERE family_id = ? AND key = ?').bind(me.family_id, key).run();
    return json({ ok: true });
  });

  router.on('PATCH', '/api/items/:id', async (req, env, { id }) => {
    const me = await requireMember(req, env);
    const item = await env.DB.prepare('SELECT * FROM shopping_items WHERE id = ? AND family_id = ?').bind(id, me.family_id).first();
    if (!item) throw new HttpError(404, 'Artikel nicht gefunden');
    const body = await readJson(req);
    const name = body.name !== undefined ? text(body.name, 'Artikel', { max: 100 }) : item.name;
    const quantity = body.quantity !== undefined ? text(body.quantity, 'Menge', { max: 30, required: false }) : item.quantity;
    let checked = item.checked;
    if (body.checked !== undefined) {
      if (typeof body.checked !== 'boolean') throw new HttpError(400, 'checked: true/false erwartet');
      checked = body.checked ? 1 : 0;
    }
    const now = Date.now();
    await env.DB.batch([
      env.DB.prepare('UPDATE shopping_items SET name = ?, quantity = ?, checked = ?, updated_at = ? WHERE id = ? AND family_id = ?')
        .bind(name, quantity, checked, now, id, me.family_id),
      bumpRev(env, me.family_id),
    ]);
    return json(itemOut({ ...item, name, quantity, checked, updated_at: now }));
  });

  router.on('DELETE', '/api/items/:id', async (req, env, { id }) => {
    const me = await requireMember(req, env);
    const res = await env.DB.prepare('DELETE FROM shopping_items WHERE id = ? AND family_id = ?').bind(id, me.family_id).run();
    if (!res.meta.changes) throw new HttpError(404, 'Artikel nicht gefunden');
    await bumpRev(env, me.family_id).run();
    return json({ ok: true });
  });

  // Alle abgehakten Artikel einer Liste entfernen.
  router.on('POST', '/api/lists/:id/clear-checked', async (req, env, { id }) => {
    const me = await requireMember(req, env);
    await ownList(env, me, id);
    await env.DB.batch([
      env.DB.prepare('DELETE FROM shopping_items WHERE list_id = ? AND family_id = ? AND checked = 1').bind(id, me.family_id),
      bumpRev(env, me.family_id),
    ]);
    return json({ ok: true });
  });
}
