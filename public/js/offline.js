// Offline-Modus für die Einkaufsliste.
// Änderungen landen sofort in einer Warteschlange (localStorage) und werden übertragen, sobald Netz da ist.
// Neue Artikel bekommen eine Kennung vom Gerät (clientId); der Server legt sie dadurch nie doppelt an.
import { api } from './core.js';

const OUTBOX = 'fk:outbox';
const CACHE = 'fk:cache:';

export const isNetworkError = (e) => e && e.status === 0;

// ---------- Zwischenspeicher der zuletzt geladenen Daten ----------
export function saveCache(key, value) {
  try { localStorage.setItem(CACHE + key, JSON.stringify(value)); } catch { /* Speicher voll: egal */ }
}
export function readCache(key) {
  try { return JSON.parse(localStorage.getItem(CACHE + key)); } catch { return null; }
}
export function clearCache() {
  for (const k of Object.keys(localStorage)) if (k.startsWith(CACHE) || k === OUTBOX) localStorage.removeItem(k);
}

// ---------- Warteschlange ----------
export function outbox() {
  try { return JSON.parse(localStorage.getItem(OUTBOX)) || []; } catch { return []; }
}
function saveOutbox(ops) { localStorage.setItem(OUTBOX, JSON.stringify(ops)); }
export function enqueue(op) { saveOutbox([...outbox(), op]); }

export function newClientId() {
  return 'c-' + crypto.randomUUID().replace(/-/g, '').slice(0, 20);
}
export const tempId = (clientId) => 'tmp-' + clientId;

let flushing = null;
// Überträgt die Warteschlange der Reihe nach. Ergebnis: true = alles übertragen.
export function flush() {
  if (!flushing) flushing = doFlush().finally(() => { flushing = null; });
  return flushing;
}

async function doFlush() {
  while (outbox().length) {
    const [op] = outbox();
    try {
      await send(op);
    } catch (e) {
      if (isNetworkError(e)) return false; // weiter offline: später erneut
      if (e.status === 401) return false;
      // Andere Fehler (z. B. Artikel inzwischen gelöscht): Änderung verwerfen, Rest übertragen.
      console.warn('Offline-Änderung verworfen:', op.type, e.message);
    }
    saveOutbox(outbox().slice(1));
  }
  return true;
}

async function send(op) {
  if (op.type === 'add') {
    const item = await api('POST', `/api/lists/${op.listId}/items`, { name: op.name, quantity: op.quantity, clientId: op.clientId });
    replaceTempId(tempId(op.clientId), item.id);
  } else if (op.type === 'bulk') {
    await api('POST', `/api/lists/${op.listId}/items/bulk`, { items: op.items });
    const { items } = await api('GET', `/api/lists/${op.listId}/items`);
    for (const it of items) if (it.clientId) replaceTempId(tempId(it.clientId), it.id);
  } else if (op.type === 'patch') {
    if (op.itemId.startsWith('tmp-')) throw Object.assign(new Error('unbekannter Artikel'), { status: 404 });
    await api('PATCH', '/api/items/' + op.itemId, op.body);
  } else if (op.type === 'delete') {
    if (op.itemId.startsWith('tmp-')) return;
    await api('DELETE', '/api/items/' + op.itemId);
  } else if (op.type === 'clearChecked') {
    await api('POST', `/api/lists/${op.listId}/clear-checked`);
  }
}

// Spätere Änderungen an einem offline angelegten Artikel auf die echte ID umschreiben.
function replaceTempId(tmp, real) {
  saveOutbox(outbox().map((o) => (o.itemId === tmp ? { ...o, itemId: real } : o)));
}

// Wartende Änderungen auf geladene Artikel anwenden (damit die Ansicht stimmt, solange sie nicht übertragen sind).
export function applyPending(listId, items) {
  let out = items.map((i) => ({ ...i }));
  for (const op of outbox()) {
    if ((op.type === 'add' || op.type === 'bulk') && op.listId === listId) {
      const adds = op.type === 'add' ? [op] : op.items;
      for (const a of adds) {
        if (!out.some((i) => i.clientId === a.clientId)) {
          out.push({ id: tempId(a.clientId), clientId: a.clientId, listId, name: a.name, quantity: a.quantity || '', checked: false, pending: true });
        }
      }
    } else if (op.type === 'patch') {
      out = out.map((i) => (i.id === op.itemId ? { ...i, ...op.body, pending: true } : i));
    } else if (op.type === 'delete') {
      out = out.filter((i) => i.id !== op.itemId);
    } else if (op.type === 'clearChecked' && op.listId === listId) {
      out = out.filter((i) => !i.checked);
    }
  }
  // offene zuerst, wie vom Server
  return [...out.filter((i) => !i.checked), ...out.filter((i) => i.checked)];
}

window.addEventListener('online', () => { flush(); });

// Ein offline angelegter Artikel wird wieder gelöscht, bevor er übertragen wurde: einfach aus der Warteschlange nehmen.
export function dropPendingAdd(clientId) {
  const tmp = tempId(clientId);
  saveOutbox(outbox()
    .map((o) => (o.type === 'bulk' ? { ...o, items: o.items.filter((i) => i.clientId !== clientId) } : o))
    .filter((o) => !(o.type === 'add' && o.clientId === clientId) && !(o.type === 'bulk' && !o.items.length) && o.itemId !== tmp));
}
