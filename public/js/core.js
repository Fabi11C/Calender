// Gemeinsame Hilfsfunktionen der Oberfläche.
import { saveCache, readCache, clearCache } from './offline.js';

export const state = { me: null, family: null, members: [] };

export async function loadMe() {
  try {
    const data = await api('GET', '/api/me');
    Object.assign(state, data);
    saveCache('me', data);
    return true;
  } catch (e) {
    if (e.status === 401) {
      state.me = state.family = null;
      state.members = [];
      clearCache(); // abgemeldet: gespeicherte Daten dieses Geräts entfernen
      return false;
    }
    // Ohne Netz mit dem zuletzt bekannten Profil weitermachen (Offline-Modus).
    const cached = e.status === 0 ? readCache('me') : null;
    if (cached) { Object.assign(state, cached); return true; }
    throw e;
  }
}

export class ApiError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

export async function api(method, path, body) {
  const opts = { method, headers: {}, credentials: 'same-origin' };
  if (body !== undefined) {
    opts.headers['content-type'] = 'application/json';
    opts.body = JSON.stringify(body);
  }
  let res;
  try {
    res = await fetch(path, opts);
  } catch {
    throw new ApiError(0, 'Keine Verbindung. Bitte später erneut versuchen.');
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(res.status, data.error || `Fehler ${res.status}`);
  return data;
}

// Element-Baukasten: Texte werden immer als Text eingefügt (kein innerHTML → sicher).
export function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === false || v === null || v === undefined) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else if (k in el && k !== 'list' && typeof v !== 'string') el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children.flat(Infinity)) {
    if (c === null || c === undefined || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
}

let toastTimer;
export function toast(msg) {
  const t = document.getElementById('toast');
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (t.hidden = true), 3000);
}

export function showError(err) {
  toast(err?.message || 'Unbekannter Fehler');
}

// Öffnet einen Dialog mit Formular. submit(formData) → true schließt den Dialog.
export function openDialog(title, content, { submitLabel = 'Speichern', onSubmit, extraButtons = [] } = {}) {
  const dlg = document.getElementById('dialog');
  const form = h('form', { method: 'dialog' },
    h('h2', {}, title),
    content,
    h('div', { class: 'dialog-actions' },
      ...extraButtons,
      h('button', { type: 'button', onclick: () => dlg.close() }, onSubmit ? 'Abbrechen' : 'Schließen'),
      onSubmit ? h('button', { type: 'submit', class: 'primary' }, submitLabel) : null,
    ),
  );
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = form.querySelector('button[type=submit]');
    btn && (btn.disabled = true);
    try {
      const done = await onSubmit(new FormData(form), form);
      if (done !== false) dlg.close();
    } catch (err) {
      showError(err);
    } finally {
      btn && (btn.disabled = false);
    }
  });
  dlg.replaceChildren(form);
  if (!dlg.open) dlg.showModal();
  const first = form.querySelector('input:not([type=checkbox]):not([type=hidden]), textarea');
  if (first && !('ontouchstart' in window)) first.focus();
  return dlg;
}

export function closeDialog() {
  document.getElementById('dialog').close();
}

export async function confirmDialog(title, text, okLabel = 'Löschen') {
  return new Promise((resolve) => {
    const dlg = openDialog(title, h('p', {}, text), {
      submitLabel: okLabel,
      onSubmit: () => resolve(true),
    });
    dlg.addEventListener('close', () => resolve(false), { once: true });
  });
}

export const COLORS = [
  '#e53935', '#d81b60', '#8e24aa', '#5e35b1', '#3949ab', '#1e88e5',
  '#039be5', '#00897b', '#43a047', '#7cb342', '#f4511e', '#fb8c00',
  '#6d4c41', '#546e7a',
];

// Farbauswahl: liefert Element mit .value
export function colorPicker(selected, taken = []) {
  const free = COLORS.find((c) => !taken.includes(c)) || COLORS[0];
  let value = selected || free;
  const input = h('input', { type: 'hidden', name: 'color', value });
  const wrap = h('div', { class: 'colors', role: 'group', 'aria-label': 'Farbe' });
  for (const c of COLORS) {
    const b = h('button', {
      type: 'button', style: { background: c }, 'aria-label': 'Farbe ' + c,
      'aria-pressed': String(c === value),
      onclick: () => {
        value = c; input.value = c;
        wrap.querySelectorAll('button').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
      },
    });
    wrap.append(b);
  }
  return h('div', {}, wrap, input);
}

export function avatar(member, size = 34) {
  return h('span', {
    class: 'avatar', style: { background: member.color, width: size + 'px', height: size + 'px', fontSize: size * 0.45 + 'px' },
    'aria-hidden': 'true',
  }, (member.name || '?').trim().charAt(0).toUpperCase());
}

export function setTitle(title, actions = []) {
  document.getElementById('title').textContent = title;
  document.getElementById('topbar-actions').replaceChildren(...actions);
}

export function euro(v) {
  return v === null || v === undefined ? '' : v.toLocaleString('de-DE', { style: 'currency', currency: 'EUR' });
}

// --- Live-Aktualisierung: fragt alle 3 s den Änderungszähler der Familie ab ---
let pollTimer = null;
let lastRev = null;
let onChange = null;

export function watchChanges(callback, el) {
  if (el && !el.isConnected) return; // Ansicht wurde inzwischen verlassen
  onChange = callback;
  lastRev = state.family?.rev ?? null;
  schedulePoll();
}
export function stopWatching() {
  onChange = null;
  clearTimeout(pollTimer);
}
// Nach eigenen Änderungen den Zähler übernehmen, damit nicht doppelt neu geladen wird.
export async function syncRev() {
  try { lastRev = (await api('GET', '/api/rev')).rev; } catch {}
}
function schedulePoll() {
  clearTimeout(pollTimer);
  if (!onChange) return;
  pollTimer = setTimeout(poll, 3000);
}
async function poll() {
  if (!onChange) return;
  if (document.visibilityState === 'visible' && navigator.onLine !== false) {
    try {
      const { rev } = await api('GET', '/api/rev');
      if (lastRev !== null && rev !== lastRev) {
        lastRev = rev;
        await onChange();
      }
      lastRev = rev;
    } catch (e) {
      if (e.status === 401) { stopWatching(); restart('#/'); }
    }
  }
  schedulePoll();
}
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && onChange) { clearTimeout(pollTimer); poll(); }
});

// Datumshilfen (lokale Zeit, Format JJJJ-MM-TT)
export function ymd(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
export function parseYmd(s) {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, m - 1, d);
}
export function fmtDate(s, opts = { weekday: 'short', day: 'numeric', month: 'short' }) {
  return parseYmd(s).toLocaleDateString('de-DE', opts);
}

// Inhalt eines Elements ersetzen und dabei leere Einträge (null/false) überspringen.
export function fill(el, ...children) {
  el.replaceChildren(...children.flat().filter((c) => c !== null && c !== undefined && c !== false));
}

// Anmeldestatus neu prüfen und zur angegebenen Ansicht wechseln (ohne Seite neu zu laden).
export function restart(hash = '#/kalender') {
  clearCache(); // Konto gewechselt oder abgemeldet: gespeicherte Offline-Daten verwerfen
  state.me = state.family = null;
  state.members = [];
  if (location.hash === hash) window.dispatchEvent(new HashChangeEvent('hashchange'));
  else location.hash = hash;
}

// Anzeige eines Wiederherstellungscodes mit Kopieren-Knopf.
export function recoveryCodeBox(code) {
  const copy = h('button', { type: 'button', class: 'full', onclick: async () => {
    try { await navigator.clipboard.writeText(code); toast('Code kopiert'); } catch { toast('Bitte den Code abschreiben'); }
  } }, 'Code kopieren');
  return h('div', { class: 'stack' },
    h('div', { class: 'recovery-code', 'aria-label': 'Wiederherstellungscode' }, code),
    copy);
}
