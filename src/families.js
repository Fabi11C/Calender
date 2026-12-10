// Familien, Mitglieder, Einladungen und Geräte-Links.
import { HttpError, json, readJson, text, color, newId, randomToken, sha256 } from './http.js';
import { createDefaultList } from './lists.js';
import { createSession, requireMember, currentMember, clearCookie } from './auth.js';

const DEVICE_LINK_MINUTES = 15;

export function bumpRev(env, familyId) {
  return env.DB.prepare('UPDATE families SET rev = rev + 1 WHERE id = ?').bind(familyId);
}

async function familyPayload(env, me) {
  const family = await env.DB.prepare('SELECT id, name, invite_token, rev FROM families WHERE id = ?')
    .bind(me.family_id).first();
  const { results: members } = await env.DB.prepare(
    'SELECT id, name, color, is_owner FROM members WHERE family_id = ? ORDER BY created_at',
  ).bind(me.family_id).all();
  return {
    me: { id: me.id, name: me.name, color: me.color, isOwner: !!me.is_owner },
    family: { id: family.id, name: family.name, inviteToken: family.invite_token, rev: family.rev },
    members: members.map((m) => ({ id: m.id, name: m.name, color: m.color, isOwner: !!m.is_owner })),
  };
}

async function dropCurrentSession(request, env) {
  // Ein bereits angemeldetes Gerät verliert seine alte Sitzung, wenn es einer neuen Familie beitritt.
  const me = await currentMember(request, env);
  if (me) await env.DB.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(me.tokenHash).run();
}

async function addMember(env, familyId, name, col, isOwner) {
  const id = newId();
  await env.DB.prepare(
    'INSERT INTO members (id, family_id, name, color, is_owner, created_at) VALUES (?, ?, ?, ?, ?, ?)',
  ).bind(id, familyId, name, col, isOwner ? 1 : 0, Date.now()).run();
  return id;
}

export function registerFamilyRoutes(router) {
  router.on('GET', '/api/me', async (req, env) => {
    const me = await requireMember(req, env);
    return json(await familyPayload(env, me));
  });

  router.on('POST', '/api/families', async (req, env) => {
    const body = await readJson(req);
    const familyName = text(body.familyName, 'Familienname', { max: 60 });
    const name = text(body.name, 'Name', { max: 40 });
    const col = color(body.color);
    await dropCurrentSession(req, env);
    const familyId = newId();
    await env.DB.prepare('INSERT INTO families (id, name, invite_token, created_at) VALUES (?, ?, ?, ?)')
      .bind(familyId, familyName, randomToken(18), Date.now()).run();
    const memberId = await addMember(env, familyId, name, col, true);
    await createDefaultList(env, familyId).run();
    const cookie = await createSession(env, memberId);
    return json({ ok: true }, 201, { 'set-cookie': cookie });
  });

  // Öffentlich: zeigt nur den Familiennamen zur Einladung.
  router.on('GET', '/api/invite/:token', async (req, env, { token }) => {
    const fam = await env.DB.prepare('SELECT name FROM families WHERE invite_token = ?').bind(token).first();
    if (!fam) throw new HttpError(404, 'Einladung ungültig oder abgelaufen');
    return json({ familyName: fam.name });
  });

  router.on('POST', '/api/join', async (req, env) => {
    const body = await readJson(req);
    const token = text(body.token, 'Einladung', { max: 100 });
    const name = text(body.name, 'Name', { max: 40 });
    const col = color(body.color);
    const fam = await env.DB.prepare('SELECT id FROM families WHERE invite_token = ?').bind(token).first();
    if (!fam) throw new HttpError(404, 'Einladung ungültig oder abgelaufen');
    await dropCurrentSession(req, env);
    const memberId = await addMember(env, fam.id, name, col, false);
    await bumpRev(env, fam.id).run();
    const cookie = await createSession(env, memberId);
    return json({ ok: true }, 201, { 'set-cookie': cookie });
  });

  // Neuen Einladungslink erzeugen; der alte wird damit ungültig.
  router.on('POST', '/api/family/invite', async (req, env) => {
    const me = await requireMember(req, env);
    if (!me.is_owner) throw new HttpError(403, 'Nur die Person, die die Familie angelegt hat, darf das');
    const token = randomToken(18);
    await env.DB.prepare('UPDATE families SET invite_token = ? WHERE id = ?').bind(token, me.family_id).run();
    return json({ inviteToken: token });
  });

  router.on('PATCH', '/api/family', async (req, env) => {
    const me = await requireMember(req, env);
    if (!me.is_owner) throw new HttpError(403, 'Nur die Person, die die Familie angelegt hat, darf das');
    const body = await readJson(req);
    const name = text(body.name, 'Familienname', { max: 60 });
    await env.DB.batch([
      env.DB.prepare('UPDATE families SET name = ? WHERE id = ?').bind(name, me.family_id),
      bumpRev(env, me.family_id),
    ]);
    return json({ ok: true });
  });

  router.on('PATCH', '/api/me', async (req, env) => {
    const me = await requireMember(req, env);
    const body = await readJson(req);
    const name = body.name !== undefined ? text(body.name, 'Name', { max: 40 }) : me.name;
    const col = body.color !== undefined ? color(body.color) : me.color;
    await env.DB.batch([
      env.DB.prepare('UPDATE members SET name = ?, color = ? WHERE id = ?').bind(name, col, me.id),
      bumpRev(env, me.family_id),
    ]);
    return json({ ok: true });
  });

  // Familie verlassen: löscht das eigene Mitglied samt Sitzungen.
  router.on('DELETE', '/api/me', async (req, env) => {
    const me = await requireMember(req, env);
    await removeMember(env, me.family_id, me.id);
    return json({ ok: true }, 200, { 'set-cookie': clearCookie() });
  });

  router.on('DELETE', '/api/family/members/:id', async (req, env, { id }) => {
    const me = await requireMember(req, env);
    if (!me.is_owner) throw new HttpError(403, 'Nur die Person, die die Familie angelegt hat, darf das');
    if (id === me.id) throw new HttpError(400, 'Zum Verlassen „Familie verlassen“ nutzen');
    const target = await env.DB.prepare('SELECT id FROM members WHERE id = ? AND family_id = ?')
      .bind(id, me.family_id).first();
    if (!target) throw new HttpError(404, 'Mitglied nicht gefunden');
    await removeMember(env, me.family_id, id);
    return json({ ok: true });
  });

  // Alles löschen (nur Ersteller:in). Fremdschlüssel mit ON DELETE CASCADE räumen auf.
  router.on('DELETE', '/api/family', async (req, env) => {
    const me = await requireMember(req, env);
    if (!me.is_owner) throw new HttpError(403, 'Nur die Person, die die Familie angelegt hat, darf das');
    await env.DB.prepare('DELETE FROM families WHERE id = ?').bind(me.family_id).run();
    return json({ ok: true }, 200, { 'set-cookie': clearCookie() });
  });

  router.on('POST', '/api/logout', async (req, env) => {
    const me = await requireMember(req, env);
    await env.DB.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(me.tokenHash).run();
    return json({ ok: true }, 200, { 'set-cookie': clearCookie() });
  });

  // Einmal-Link, um dasselbe Mitglied auf einem weiteren Gerät anzumelden.
  router.on('POST', '/api/me/device-link', async (req, env) => {
    const me = await requireMember(req, env);
    const token = randomToken(24);
    await env.DB.batch([
      env.DB.prepare('DELETE FROM device_links WHERE expires_at < ?').bind(Date.now()),
      env.DB.prepare('INSERT INTO device_links (token_hash, member_id, expires_at) VALUES (?, ?, ?)')
        .bind(await sha256(token), me.id, Date.now() + DEVICE_LINK_MINUTES * 60000),
    ]);
    return json({ token, minutes: DEVICE_LINK_MINUTES });
  });

  router.on('POST', '/api/device-login', async (req, env) => {
    const body = await readJson(req);
    const token = text(body.token, 'Link', { max: 100 });
    const hash = await sha256(token);
    // Link wird beim Einlösen sofort gelöscht (nur einmal nutzbar).
    const link = await env.DB.prepare('DELETE FROM device_links WHERE token_hash = ? RETURNING member_id, expires_at')
      .bind(hash).first();
    if (!link || link.expires_at < Date.now()) throw new HttpError(404, 'Link ungültig oder abgelaufen');
    await dropCurrentSession(req, env);
    const cookie = await createSession(env, link.member_id);
    return json({ ok: true }, 200, { 'set-cookie': cookie });
  });

  // Günstige Abfrage für die Live-Aktualisierung.
  router.on('GET', '/api/rev', async (req, env) => {
    const me = await requireMember(req, env);
    const row = await env.DB.prepare('SELECT rev FROM families WHERE id = ?').bind(me.family_id).first();
    return json({ rev: row.rev });
  });
}

async function removeMember(env, familyId, memberId) {
  const { results } = await env.DB.prepare('SELECT id, is_owner FROM members WHERE family_id = ? ORDER BY created_at')
    .bind(familyId).all();
  const others = results.filter((m) => m.id !== memberId);
  if (others.length === 0) {
    await env.DB.prepare('DELETE FROM families WHERE id = ?').bind(familyId).run();
    return;
  }
  const stmts = [env.DB.prepare('DELETE FROM members WHERE id = ?').bind(memberId)];
  const leaving = results.find((m) => m.id === memberId);
  if (leaving?.is_owner) {
    // Älteste verbleibende Person übernimmt.
    stmts.push(env.DB.prepare('UPDATE members SET is_owner = 1 WHERE id = ?').bind(others[0].id));
  }
  stmts.push(bumpRev(env, familyId));
  await env.DB.batch(stmts);
}
