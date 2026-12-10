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
