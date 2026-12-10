// Ausgewählte Märkte (pro Gerät gespeichert).
const KEY = 'fk:markets';
const CURRENT = 'fk:market';
const DEFAULT = ['aldi_sued'];

export function getMarkets() {
  try {
    const v = JSON.parse(localStorage.getItem(KEY));
    if (Array.isArray(v) && v.length && v.every((x) => typeof x === 'string')) return v;
  } catch {}
  return DEFAULT;
}
export function setMarkets(list) { localStorage.setItem(KEY, JSON.stringify(list)); }
export function getMarket() {
  const m = localStorage.getItem(CURRENT);
  const all = getMarkets();
  return all.includes(m) ? m : all[0];
}
export function setMarket(m) { localStorage.setItem(CURRENT, m); }
