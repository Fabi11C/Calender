// Wiederkehrende Termine aufklappen. Alle Daten sind lokale Kalenderdaten "JJJJ-MM-TT"
// (die Familie lebt in einer Zeitzone), deshalb gibt es keine Probleme mit der Zeitumstellung.

const DAY = 86400000;

export function isDate(s) {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const [y, m, d] = s.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1, d));
  return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d && y >= 1900 && y <= 2200;
}

export function isTime(s) {
  return typeof s === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(s);
}

export function toDays(s) {
  const [y, m, d] = s.split('-').map(Number);
  return Date.UTC(y, m - 1, d) / DAY;
}

export function fromDays(n) {
  return new Date(n * DAY).toISOString().slice(0, 10);
}

export function addDays(s, n) {
  return fromDays(toDays(s) + n);
}

// Kandidat Nr. n einer Serie; null, wenn es den Tag nicht gibt (z. B. 31. Februar).
function nth(start, freq, interval, n) {
  const [y, m, d] = start.split('-').map(Number);
  if (freq === 'daily') return addDays(start, n * interval);
  if (freq === 'weekly') return addDays(start, n * interval * 7);
  if (freq === 'monthly') {
    const months = m - 1 + n * interval;
    const yy = y + Math.floor(months / 12);
    const mm = months % 12;
    const t = new Date(Date.UTC(yy, mm, d));
    return t.getUTCMonth() === mm ? t.toISOString().slice(0, 10) : null;
  }
  if (freq === 'yearly') {
    const t = new Date(Date.UTC(y + n * interval, m - 1, d));
    return t.getUTCMonth() === m - 1 ? t.toISOString().slice(0, 10) : null;
  }
  throw new Error('Unbekannte Wiederholung');
}

// Liefert alle Startdaten von Vorkommen, die den Zeitraum [from, to] berühren.
// event: { start_date, end_date, freq, interval, until, exdates: [] }
export function occurrences(event, from, to) {
  const span = toDays(event.end_date) - toDays(event.start_date); // Dauer in Tagen
  if (!event.freq) {
    return event.start_date <= to && event.end_date >= from ? [event.start_date] : [];
  }
  const interval = event.interval || 1;
  const ex = new Set(event.exdates || []);
  const last = event.until && event.until < to ? event.until : to;
  const out = [];
  // Für tägliche/wöchentliche Serien direkt in die Nähe von "from" springen.
  let n = 0;
  const earliest = toDays(from) - span;
  const startDays = toDays(event.start_date);
  if (event.freq === 'daily' || event.freq === 'weekly') {
    const step = interval * (event.freq === 'weekly' ? 7 : 1);
    n = Math.max(0, Math.floor((earliest - startDays) / step));
  } else if (event.freq === 'monthly') {
    n = Math.max(0, Math.floor(((earliest - startDays) / 31) / interval) - 1);
  } else if (event.freq === 'yearly') {
    n = Math.max(0, Math.floor(((earliest - startDays) / 366) / interval) - 1);
  }
  for (let guard = 0; guard < 5000; guard++, n++) {
    const occ = nth(event.start_date, event.freq, interval, n);
    if (occ === null) continue;
    if (occ > last) break;
    if (ex.has(occ)) continue;
    if (addDays(occ, span) >= from) out.push(occ);
  }
  return out;
}

// Prüft, ob ein Datum ein echtes Vorkommen der Serie ist.
export function isOccurrence(event, date) {
  return occurrences(event, date, date).some((d) => d === date);
}

// Monate addieren; gibt es den Tag im Zielmonat nicht, wird der letzte Tag genommen (31.1. + 1 Monat = 28./29.2.).
export function addMonths(s, n) {
  const [y, m, d] = s.split('-').map(Number);
  const months = m - 1 + n;
  const yy = y + Math.floor(months / 12);
  const mm = ((months % 12) + 12) % 12;
  const last = new Date(Date.UTC(yy, mm + 1, 0)).getUTCDate();
  return new Date(Date.UTC(yy, mm, Math.min(d, last))).toISOString().slice(0, 10);
}
