// Gesetzliche Feiertage in Bayern und besondere Tage, ohne externe Quelle berechnet.
import { addDays, fromDays, toDays } from './recurrence.js';

const pad = (n) => String(n).padStart(2, '0');
const date = (y, m, d) => `${y}-${pad(m)}-${pad(d)}`;

// Ostersonntag (gregorianisch, Algorithmus nach Meeus/Jones/Butcher)
export function easterSunday(y) {
  const a = y % 19;
  const b = Math.floor(y / 100);
  const c = y % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return date(y, month, day);
}

const weekday = (s) => (toDays(s) + 4) % 7; // 0 = Sonntag (1.1.1970 war ein Donnerstag)

// n-ter Sonntag eines Monats (n = -1: letzter)
function nthSunday(y, m, n) {
  if (n > 0) {
    const first = date(y, m, 1);
    return addDays(first, ((7 - weekday(first)) % 7) + (n - 1) * 7);
  }
  const last = fromDays(toDays(date(m === 12 ? y + 1 : y, m === 12 ? 1 : m + 1, 1)) - 1);
  return addDays(last, -weekday(last));
}

// type: 'holiday' = gesetzlicher Feiertag (Bayern), 'special' = besonderer Tag (kein Feiertag)
export function holidaysOfYear(y) {
  const easter = easterSunday(y);
  const e = (n) => addDays(easter, n);
  const advent4 = addDays(date(y, 12, 24), -weekday(date(y, 12, 24))); // Sonntag am oder vor dem 24.12.
  return [
    ['holiday', date(y, 1, 1), 'Neujahr'],
    ['holiday', date(y, 1, 6), 'Heilige Drei Könige'],
    ['special', date(y, 2, 14), 'Valentinstag'],
    ['special', e(-48), 'Rosenmontag'],
    ['special', e(-47), 'Faschingsdienstag'],
    ['special', e(-46), 'Aschermittwoch'],
    ['special', nthSunday(y, 3, -1), 'Beginn der Sommerzeit (Uhr 1 Stunde vor)'],
    ['holiday', e(-2), 'Karfreitag'],
    ['special', e(0), 'Ostersonntag'],
    ['holiday', e(1), 'Ostermontag'],
    ['holiday', date(y, 5, 1), 'Tag der Arbeit'],
    ['special', nthSunday(y, 5, 2), 'Muttertag'],
    ['holiday', e(39), 'Christi Himmelfahrt'],
    ['special', e(49), 'Pfingstsonntag'],
    ['holiday', e(50), 'Pfingstmontag'],
    ['holiday', e(60), 'Fronleichnam'],
    ['holiday', date(y, 8, 15), 'Mariä Himmelfahrt', 'Feiertag in Gemeinden mit überwiegend katholischer Bevölkerung'],
    ['holiday', date(y, 10, 3), 'Tag der Deutschen Einheit'],
    ['special', nthSunday(y, 10, -1), 'Ende der Sommerzeit (Uhr 1 Stunde zurück)'],
    ['special', date(y, 10, 31), 'Halloween'],
    ['holiday', date(y, 11, 1), 'Allerheiligen'],
    ['special', addDays(advent4, -21), '1. Advent'],
    ['special', addDays(advent4, -14), '2. Advent'],
    ['special', date(y, 12, 6), 'Nikolaus'],
    ['special', addDays(advent4, -7), '3. Advent'],
    ['special', advent4, '4. Advent'],
    ['special', date(y, 12, 24), 'Heiligabend'],
    ['holiday', date(y, 12, 25), '1. Weihnachtsfeiertag'],
    ['holiday', date(y, 12, 26), '2. Weihnachtsfeiertag'],
    ['special', date(y, 12, 31), 'Silvester'],
  ].map(([type, d, name, note]) => ({ type, date: d, name, ...(note ? { note } : {}) }));
}

export function holidaysBetween(from, to) {
  const out = [];
  for (let y = Number(from.slice(0, 4)); y <= Number(to.slice(0, 4)); y++) {
    for (const h of holidaysOfYear(y)) if (h.date >= from && h.date <= to) out.push(h);
  }
  // Fällt der 4. Advent auf Heiligabend, stehen beide am selben Tag – das ist richtig so.
  return out.sort((a, b) => a.date.localeCompare(b.date));
}
