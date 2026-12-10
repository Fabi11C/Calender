// Passwörter werden nur als PBKDF2-SHA256-Hash mit zufälligem Salz gespeichert.
// 50.000 Durchgänge passen in die CPU-Grenze des kostenlosen Workers-Tarifs (gemessen ca. 8 ms).
// Die Zahl steht im Hash, sie kann später erhöht werden; alte Hashes bleiben gültig.
import { HttpError } from './http.js';

const ITERATIONS = 50000;
const enc = new TextEncoder();

const b64 = (bytes) => btoa(String.fromCharCode(...bytes));
const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

async function derive(password, salt, iterations) {
  const key = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, key, 256));
}

export async function hashPassword(password) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  return `pbkdf2-sha256$${ITERATIONS}$${b64(salt)}$${b64(await derive(password, salt, ITERATIONS))}`;
}

export async function verifyPassword(password, stored) {
  if (!stored) return false;
  const [algo, it, salt, hash] = stored.split('$');
  if (algo !== 'pbkdf2-sha256') return false;
  const actual = await derive(password, unb64(salt), Number(it));
  const expected = unb64(hash);
  if (actual.length !== expected.length) return false;
  let diff = 0; // Vergleich in konstanter Zeit
  for (let i = 0; i < actual.length; i++) diff |= actual[i] ^ expected[i];
  return diff === 0;
}

export function checkPassword(p, field = 'Passwort') {
  if (typeof p !== 'string' || p.length < 8) throw new HttpError(400, `${field}: mindestens 8 Zeichen`);
  if (p.length > 200) throw new HttpError(400, `${field} ist zu lang`);
  return p;
}

export function checkEmail(e) {
  if (typeof e !== 'string') throw new HttpError(400, 'E-Mail fehlt');
  const v = e.trim().toLowerCase();
  if (v.length > 200 || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v)) throw new HttpError(400, 'Ungültige E-Mail-Adresse');
  return v;
}

// Wiederherstellungscode im Format XXXX-XXXX-XXXX, ohne leicht verwechselbare Zeichen (0/O, 1/I/L).
// 12 Zeichen aus 31 möglichen ≈ 59 Bit Zufall.
const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

export function newRecoveryCode() {
  const out = [];
  while (out.length < 12) {
    for (const b of crypto.getRandomValues(new Uint8Array(16))) {
      if (b < 248 && out.length < 12) out.push(CODE_ALPHABET[b % 31]); // 248 = 8·31, keine Verzerrung
    }
  }
  return `${out.slice(0, 4).join('')}-${out.slice(4, 8).join('')}-${out.slice(8).join('')}`;
}

// Eingaben wie „k7qf 29xm tr4p“ oder „K7QF29XMTR4P“ in die Standardform bringen.
export function normalizeRecoveryCode(input) {
  const c = String(input || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (c.length !== 12) return null;
  return `${c.slice(0, 4)}-${c.slice(4, 8)}-${c.slice(8)}`;
}

// Der Code ist selbst ein langer Zufallswert; ein schneller SHA-256-Hash mit Salz genügt
// (spart die ~8 ms des langsamen Passwort-Hashings und bleibt in der CPU-Grenze des Gratis-Tarifs).
export async function hashRecoveryCode(code) {
  const salt = b64(crypto.getRandomValues(new Uint8Array(16)));
  return `sha256$${salt}$${await sha256b64(`${salt}:${code}`)}`;
}

export async function verifyRecoveryCode(code, stored) {
  if (!code || !stored) return false;
  const [algo, salt, hash] = stored.split('$');
  if (algo !== 'sha256') return false;
  const actual = await sha256b64(`${salt}:${code}`);
  let diff = actual.length ^ hash.length;
  for (let i = 0; i < Math.min(actual.length, hash.length); i++) diff |= actual.charCodeAt(i) ^ hash.charCodeAt(i);
  return diff === 0;
}

async function sha256b64(s) {
  return b64(new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(s))));
}
