// Familien, Mitglieder (Konten mit E-Mail und Passwort), Einladungen und Einmal-Links.
import { HttpError, json, readJson, text, color, newId, randomToken, sha256 } from './http.js';
import { createDefaultList } from './lists.js';
import { createSession, requireMember, currentMember, clearCookie } from './auth.js';
import { hashPassword, verifyPassword, checkPassword, checkEmail, newRecoveryCode, normalizeRecoveryCode, hashRecoveryCode, verifyRecoveryCode } from './passwords.js';
import { mailEnabled, sendMail, resetMail } from './mail.js';

const DEVICE_LINK_MINUTES = 15;
const RESET_LINK_MINUTES = 60;
const MAIL_LINK_MINUTES = 30;
const MAIL_COOLDOWN_MINUTES = 5;
const MAX_ACTIVE_MAIL_LINKS = 3;
const MAX_FAILED = 5;
const LOCK_MINUTES = 15;
const OWNER_ONLY = 'Nur die Person, die die Familie angelegt hat, darf das';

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
    // Die eigene E-Mail-Adresse sieht nur man selbst; die Mitgliederliste enthält keine.
    me: { id: me.id, name: me.name, color: me.color, isOwner: !!me.is_owner, email: me.email || null, hasPassword: !!me.password_hash, hasRecoveryCode: !!me.recovery_hash },
    family: { id: family.id, name: family.name, inviteToken: family.invite_token, rev: family.rev },
    members: members.map((m) => ({ id: m.id, name: m.name, color: m.color, isOwner: !!m.is_owner })),
  };
}

async function dropCurrentSession(request, env) {
  // Ein bereits angemeldetes Gerät verliert seine alte Sitzung, wenn es einer neuen Familie beitritt.
  const me = await currentMember(request, env);
  if (me) await env.DB.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(me.tokenHash).run();
}

function insertMember(env, id, familyId, a, isOwner) {
  return env.DB.prepare(
    'INSERT INTO members (id, family_id, name, color, is_owner, created_at, email, password_hash, recovery_hash) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
  ).bind(id, familyId, a.name, a.color, isOwner ? 1 : 0, Date.now(), a.email, a.passwordHash, a.recoveryHash);
}

// Liest E-Mail, Passwort, Benutzername und Farbe für ein neues Konto.
async function readAccount(env, body) {
  const email = checkEmail(body.email);
  const password = checkPassword(body.password);
  const name = text(body.name, 'Benutzername', { max: 40 });
  const col = color(body.color);
  await ensureEmailFree(env, email);
  const recoveryCode = newRecoveryCode();
  return { email, name, color: col, passwordHash: await hashPassword(password), recoveryCode, recoveryHash: await hashRecoveryCode(recoveryCode) };
}

async function ensureEmailFree(env, email, exceptId = '') {
  const taken = await env.DB.prepare('SELECT id FROM members WHERE email = ? AND id != ?').bind(email, exceptId).first();
  if (taken) throw new HttpError(409, 'Mit dieser E-Mail-Adresse gibt es schon ein Konto. Bitte melde dich an.');
}

// Benutzernamen sind innerhalb einer Familie eindeutig (Groß-/Kleinschreibung egal).
async function ensureNameFree(env, familyId, name, exceptId = '') {
  const taken = await env.DB.prepare('SELECT id FROM members WHERE family_id = ? AND lower(name) = lower(?) AND id != ?')
    .bind(familyId, name, exceptId).first();
  if (taken) throw new HttpError(409, `Den Benutzernamen „${name}“ gibt es in der Familie schon`);
}

async function loadAccount(env, memberId) {
  return env.DB.prepare('SELECT id, family_id, email, password_hash, recovery_hash FROM members WHERE id = ?').bind(memberId).first();
}

export function registerFamilyRoutes(router) {
  router.on('GET', '/api/me', async (req, env) => {
    const me = await requireMember(req, env);
    const acc = await loadAccount(env, me.id);
    return json(await familyPayload(env, { ...me, email: acc.email, password_hash: acc.password_hash, recovery_hash: acc.recovery_hash }));
  });

  router.on('POST', '/api/families', async (req, env) => {
    const body = await readJson(req);
    const familyName = text(body.familyName, 'Familienname', { max: 60 });
    const account = await readAccount(env, body);
    await dropCurrentSession(req, env);
    const familyId = newId();
    const memberId = newId();
    await env.DB.batch([
      env.DB.prepare('INSERT INTO families (id, name, invite_token, created_at) VALUES (?, ?, ?, ?)')
        .bind(familyId, familyName, randomToken(18), Date.now()),
      insertMember(env, memberId, familyId, account, true),
      createDefaultList(env, familyId),
    ]);
    const cookie = await createSession(env, memberId);
    // Der Wiederherstellungscode wird nur dieses eine Mal angezeigt.
    return json({ ok: true, recoveryCode: account.recoveryCode }, 201, { 'set-cookie': cookie });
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
    const fam = await env.DB.prepare('SELECT id FROM families WHERE invite_token = ?').bind(token).first();
    if (!fam) throw new HttpError(404, 'Einladung ungültig oder abgelaufen');
    const account = await readAccount(env, body);
    await ensureNameFree(env, fam.id, account.name);
    await dropCurrentSession(req, env);
    const memberId = newId();
    await env.DB.batch([insertMember(env, memberId, fam.id, account, false), bumpRev(env, fam.id)]);
    const cookie = await createSession(env, memberId);
    return json({ ok: true, recoveryCode: account.recoveryCode }, 201, { 'set-cookie': cookie });
  });

  // Neuen Einladungslink erzeugen; der alte wird damit ungültig.
  router.on('POST', '/api/family/invite', async (req, env) => {
    const me = await requireMember(req, env);
    if (!me.is_owner) throw new HttpError(403, OWNER_ONLY);
    const token = randomToken(18);
    await env.DB.prepare('UPDATE families SET invite_token = ? WHERE id = ?').bind(token, me.family_id).run();
    return json({ inviteToken: token });
  });

  router.on('PATCH', '/api/family', async (req, env) => {
    const me = await requireMember(req, env);
    if (!me.is_owner) throw new HttpError(403, OWNER_ONLY);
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
    const name = body.name !== undefined ? text(body.name, 'Benutzername', { max: 40 }) : me.name;
    const col = body.color !== undefined ? color(body.color) : me.color;
    if (name !== me.name) await ensureNameFree(env, me.family_id, name, me.id);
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
    if (!me.is_owner) throw new HttpError(403, OWNER_ONLY);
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
    if (!me.is_owner) throw new HttpError(403, OWNER_ONLY);
    await env.DB.prepare('DELETE FROM families WHERE id = ?').bind(me.family_id).run();
    return json({ ok: true }, 200, { 'set-cookie': clearCookie() });
  });

  router.on('POST', '/api/logout', async (req, env) => {
    const me = await requireMember(req, env);
    await env.DB.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(me.tokenHash).run();
    return json({ ok: true }, 200, { 'set-cookie': clearCookie() });
  });

  // Öffentliche Einstellungen für die Anmeldeseite.
  router.on('GET', '/api/config', async (req, env) => json({ mailReset: mailEnabled(env) }));

  // Passwort vergessen mit Wiederherstellungscode. Fehlversuche zählen wie beim Anmelden (Sperre nach 5).
  // Der Code gilt nur einmal: Nach Benutzung gibt es einen neuen, der einmal angezeigt wird.
  router.on('POST', '/api/recover', async (req, env) => {
    const body = await readJson(req);
    const wrong = new HttpError(401, 'E-Mail-Adresse oder Wiederherstellungscode ist falsch');
    let email;
    try { email = checkEmail(body.email); } catch { throw wrong; }
    const code = normalizeRecoveryCode(body.code);
    const password = checkPassword(body.password, 'Neues Passwort');
    const m = await env.DB.prepare('SELECT id, recovery_hash, failed_logins, locked_until FROM members WHERE email = ?').bind(email).first();
    if (m?.locked_until && m.locked_until > Date.now()) {
      throw new HttpError(429, `Zu viele Fehlversuche. Bitte in ${Math.ceil((m.locked_until - Date.now()) / 60000)} Minuten erneut versuchen.`);
    }
    if (!m || !code || !(await verifyRecoveryCode(code, m.recovery_hash))) {
      if (m) await registerFailure(env, m);
      throw wrong;
    }
    const nextCode = newRecoveryCode();
    await env.DB.batch([
      env.DB.prepare('UPDATE members SET password_hash = ?, recovery_hash = ?, failed_logins = 0, locked_until = NULL WHERE id = ?')
        .bind(await hashPassword(password), await hashRecoveryCode(nextCode), m.id),
      env.DB.prepare('DELETE FROM sessions WHERE member_id = ?').bind(m.id),
    ]);
    await dropCurrentSession(req, env);
    const cookie = await createSession(env, m.id);
    return json({ ok: true, recoveryCode: nextCode }, 200, { 'set-cookie': cookie });
  });

  // Neuen Wiederherstellungscode erstellen (der alte wird ungültig). Passwort zur Bestätigung nötig.
  router.on('POST', '/api/me/recovery-code', async (req, env) => {
    const me = await requireMember(req, env);
    const acc = await loadAccount(env, me.id);
    const body = await readJson(req);
    if (acc.password_hash && !(await verifyPassword(String(body.currentPassword || ''), acc.password_hash))) {
      throw new HttpError(403, 'Das Passwort stimmt nicht');
    }
    const code = newRecoveryCode();
    await env.DB.prepare('UPDATE members SET recovery_hash = ? WHERE id = ?').bind(await hashRecoveryCode(code), me.id).run();
    return json({ recoveryCode: code });
  });

  // Anmelden mit E-Mail und Passwort. Nach 5 Fehlversuchen 15 Minuten gesperrt.
  router.on('POST', '/api/login', async (req, env) => {
    const body = await readJson(req);
    const wrong = new HttpError(401, 'E-Mail-Adresse oder Passwort ist falsch');
    let email;
    try { email = checkEmail(body.email); } catch { throw wrong; }
    if (typeof body.password !== 'string' || body.password.length > 200) throw wrong;
    const m = await env.DB.prepare('SELECT id, password_hash, failed_logins, locked_until FROM members WHERE email = ?').bind(email).first();
    if (m?.locked_until && m.locked_until > Date.now()) {
      throw new HttpError(429, `Zu viele Fehlversuche. Bitte in ${Math.ceil((m.locked_until - Date.now()) / 60000)} Minuten erneut versuchen.`);
    }
    if (!m || !(await verifyPassword(body.password, m.password_hash))) {
      if (m) await registerFailure(env, m);
      throw wrong;
    }
    await dropCurrentSession(req, env);
    await env.DB.prepare('UPDATE members SET failed_logins = 0, locked_until = NULL WHERE id = ?').bind(m.id).run();
    const cookie = await createSession(env, m.id);
    return json({ ok: true }, 200, { 'set-cookie': cookie });
  });

  // E-Mail-Adresse und/oder Passwort ändern. Wer schon ein Passwort hat, muss es bestätigen.
  router.on('PUT', '/api/me/credentials', async (req, env) => {
    const me = await requireMember(req, env);
    const acc = await loadAccount(env, me.id);
    const body = await readJson(req);
    if (acc.password_hash && !(await verifyPassword(String(body.currentPassword || ''), acc.password_hash))) {
      throw new HttpError(403, 'Das aktuelle Passwort stimmt nicht');
    }
    const email = body.email !== undefined && body.email !== '' ? checkEmail(body.email) : acc.email;
    if (!email) throw new HttpError(400, 'E-Mail fehlt');
    if (email !== acc.email) await ensureEmailFree(env, email, me.id);
    let hash = acc.password_hash;
    if (body.newPassword) hash = await hashPassword(checkPassword(body.newPassword, 'Neues Passwort'));
    if (!hash) throw new HttpError(400, 'Passwort fehlt');
    const stmts = [env.DB.prepare('UPDATE members SET email = ?, password_hash = ? WHERE id = ?').bind(email, hash, me.id)];
    // Neues Passwort: alle anderen Geräte abmelden.
    if (hash !== acc.password_hash) stmts.push(env.DB.prepare('DELETE FROM sessions WHERE member_id = ? AND token_hash != ?').bind(me.id, me.tokenHash));
    await env.DB.batch(stmts);
    return json({ ok: true });
  });

  // Passwort vergessen: Die Ersteller:in der Familie erzeugt einen Einmal-Link (60 Minuten gültig).
  router.on('POST', '/api/family/members/:id/reset-link', async (req, env, { id }) => {
    const me = await requireMember(req, env);
    if (!me.is_owner) throw new HttpError(403, OWNER_ONLY);
    const target = await env.DB.prepare('SELECT id FROM members WHERE id = ? AND family_id = ?').bind(id, me.family_id).first();
    if (!target) throw new HttpError(404, 'Mitglied nicht gefunden');
    const token = randomToken(24);
    await env.DB.batch([
      env.DB.prepare('DELETE FROM device_links WHERE expires_at < ?').bind(Date.now()),
      env.DB.prepare("INSERT INTO device_links (token_hash, member_id, expires_at, purpose) VALUES (?, ?, ?, 'reset')")
        .bind(await sha256(token), id, Date.now() + RESET_LINK_MINUTES * 60000),
    ]);
    return json({ token, minutes: RESET_LINK_MINUTES });
  });

  // Passwort vergessen per E-Mail. Die Antwort ist immer gleich, damit niemand erfährt,
  // ob es zu einer Adresse ein Konto gibt. Pro Konto höchstens eine Mail alle 5 Minuten.
  router.on('POST', '/api/password-forgot', async (req, env, _p, ctx, url) => {
    if (!mailEnabled(env)) {
      throw new HttpError(503, 'Der E-Mail-Versand ist nicht eingerichtet. Bitte die Person, die eure Familie angelegt hat, um einen Link zum Zurücksetzen.');
    }
    const body = await readJson(req);
    const answer = json({ ok: true, message: 'Falls es ein Konto mit dieser E-Mail-Adresse gibt, haben wir dir einen Link geschickt. Schau auch im Spam-Ordner nach.' });
    let email;
    try { email = checkEmail(body.email); } catch { return answer; }
    const m = await env.DB.prepare('SELECT id, name FROM members WHERE email = ?').bind(email).first();
    if (!m) return answer;
    const now = Date.now();
    const { results: active } = await env.DB.prepare(
      "SELECT expires_at FROM device_links WHERE member_id = ? AND purpose = 'reset' AND expires_at > ?",
    ).bind(m.id, now).all();
    const newestCreated = Math.max(0, ...active.map((l) => l.expires_at - MAIL_LINK_MINUTES * 60000));
    if (active.length >= MAX_ACTIVE_MAIL_LINKS || now - newestCreated < MAIL_COOLDOWN_MINUTES * 60000) return answer;
    const token = randomToken(24);
    await env.DB.batch([
      env.DB.prepare('DELETE FROM device_links WHERE expires_at < ?').bind(now),
      env.DB.prepare("INSERT INTO device_links (token_hash, member_id, expires_at, purpose) VALUES (?, ?, ?, 'reset')")
        .bind(await sha256(token), m.id, now + MAIL_LINK_MINUTES * 60000),
    ]);
    const origin = (env.APP_URL || url.origin).replace(/\/$/, '');
    const mail = resetMail({ name: m.name, url: `${origin}/#/passwort/${token}`, minutes: MAIL_LINK_MINUTES });
    // Im Hintergrund senden: Die Antwortzeit verrät so nicht, ob eine Mail verschickt wurde.
    ctx.waitUntil(sendMail(env, { to: email, ...mail }).catch(() => {}));
    return answer;
  });

  router.on('POST', '/api/password-reset', async (req, env) => {
    const body = await readJson(req);
    const token = text(body.token, 'Link', { max: 100 });
    const password = checkPassword(body.password, 'Neues Passwort');
    const link = await env.DB.prepare("DELETE FROM device_links WHERE token_hash = ? AND purpose = 'reset' RETURNING member_id, expires_at")
      .bind(await sha256(token)).first();
    if (!link || link.expires_at < Date.now()) throw new HttpError(404, 'Link ungültig oder abgelaufen');
    await env.DB.batch([
      env.DB.prepare('UPDATE members SET password_hash = ?, failed_logins = 0, locked_until = NULL WHERE id = ?')
        .bind(await hashPassword(password), link.member_id),
      env.DB.prepare('DELETE FROM sessions WHERE member_id = ?').bind(link.member_id),
    ]);
    await dropCurrentSession(req, env);
    const cookie = await createSession(env, link.member_id);
    return json({ ok: true }, 200, { 'set-cookie': cookie });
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
    const link = await env.DB.prepare("DELETE FROM device_links WHERE token_hash = ? AND purpose = 'device' RETURNING member_id, expires_at")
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

// Fehlversuch zählen; beim fünften 15 Minuten sperren.
async function registerFailure(env, m) {
  const failed = m.failed_logins + 1;
  await env.DB.prepare('UPDATE members SET failed_logins = ?, locked_until = ? WHERE id = ?')
    .bind(failed >= MAX_FAILED ? 0 : failed, failed >= MAX_FAILED ? Date.now() + LOCK_MINUTES * 60000 : null, m.id).run();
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
