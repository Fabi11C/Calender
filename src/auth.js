// Anmeldung ohne Passwort: ein zufälliges Token im HttpOnly-Cookie.
// In der Datenbank liegt nur dessen SHA-256-Hash.
import { HttpError, randomToken, sha256 } from './http.js';

const COOKIE = 'fk_sid';
const DAY = 24 * 60 * 60 * 1000;
const SESSION_DAYS = 365;

function readCookie(request, name) {
  const header = request.headers.get('cookie') || '';
  for (const part of header.split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k === name) return v.join('=');
  }
  return null;
}

export function sessionCookie(token, maxAgeDays = SESSION_DAYS) {
  return `${COOKIE}=${token}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAgeDays * 86400}`;
}

export function clearCookie() {
  return `${COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0`;
}

// Legt eine Sitzung an und liefert den Set-Cookie-Header.
export async function createSession(env, memberId) {
  const token = randomToken();
  await env.DB.prepare('INSERT INTO sessions (token_hash, member_id, expires_at) VALUES (?, ?, ?)')
    .bind(await sha256(token), memberId, Date.now() + SESSION_DAYS * DAY)
    .run();
  return sessionCookie(token);
}

// Liefert das angemeldete Mitglied (mit family_id) oder null.
export async function currentMember(request, env) {
  const token = readCookie(request, COOKIE);
  if (!token || token.length > 100) return null;
  const hash = await sha256(token);
  const row = await env.DB.prepare(
    `SELECT m.id, m.family_id, m.name, m.color, m.is_owner, s.expires_at
       FROM sessions s JOIN members m ON m.id = s.member_id
      WHERE s.token_hash = ?`,
  ).bind(hash).first();
  if (!row) return null;
  if (row.expires_at < Date.now()) {
    await env.DB.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(hash).run();
    return null;
  }
  // Gleitende Verlängerung, damit aktive Geräte angemeldet bleiben.
  if (row.expires_at - Date.now() < (SESSION_DAYS / 2) * DAY) {
    await env.DB.prepare('UPDATE sessions SET expires_at = ? WHERE token_hash = ?')
      .bind(Date.now() + SESSION_DAYS * DAY, hash).run();
    row.renewCookie = sessionCookie(token);
  }
  row.tokenHash = hash;
  return row;
}

export async function requireMember(request, env) {
  const m = await currentMember(request, env);
  if (!m) throw new HttpError(401, 'Nicht angemeldet');
  return m;
}

// Schreibende Anfragen von fremden Seiten abweisen (zusätzlich zu SameSite=Lax).
export function checkOrigin(request) {
  if (request.method === 'GET' || request.method === 'HEAD') return;
  const origin = request.headers.get('origin');
  if (origin && new URL(origin).host !== new URL(request.url).host) {
    throw new HttpError(403, 'Fremde Herkunft');
  }
}
