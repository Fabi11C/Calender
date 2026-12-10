// Text vereinfachen, damit „Hähnchen“, „HAEHNCHEN“ und „Hähnchen-Brust“ vergleichbar werden.
export function normalize(s) {
  return String(s || '')
    .toLowerCase()
    .replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss')
    .normalize('NFKD').replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

const STOP = new Set(['und', 'mit', 'fuer', 'der', 'die', 'das', 'von', 'oder', 'ohne', 'ca', 'stk', 'stueck', 'pack', 'packung',
  'kg', 'ml', 'liter', 'gramm', 'flasche', 'dose', 'glas', 'beutel', 'becher', 'neu']);

// Suchwörter aus einem Einkaufsartikel: ohne Zahlen, Einheiten und Füllwörter.
export function itemTokens(name) {
  return normalize(name).split(' ').filter((t) => t.length >= 3 && !/^\d/.test(t) && !STOP.has(t));
}

// Einfache Grundform für Plural/Endungen: „aepfel“ bleibt, „tomaten“ → „tomat“, „eier“ bleibt.
function stem(w) {
  if (w.length > 5 && w.endsWith('en')) return w.slice(0, -2);
  if (w.length > 4 && (w.endsWith('n') || w.endsWith('e') || w.endsWith('s'))) return w.slice(0, -1);
  return w;
}

// Passt ein Wort aus der Einkaufsliste zu einem Wort aus dem Angebot?
// Deutsche Zusammensetzungen enden mit dem Hauptwort: „Milch“ passt zu „Vollmilch“, aber nicht zu „Milchreis“.
// Wörter, die zufällig auf ein anderes Wort enden („Schwein“ endet auf „wein“).
const FALSE_FRIENDS = { wein: ['schwein', 'schweine'], ente: ['rente', 'polente'] };

function wordMatches(t, w) {
  if (w === t) return true;
  if (FALSE_FRIENDS[t]?.includes(w)) return false;
  if (t.length >= 4 && w.endsWith(t)) return true;
  const st = stem(t);
  const sw = stem(w);
  return st.length >= 4 && (sw === st || sw.endsWith(st));
}

export function matchesItem(tokens, offerSearch) {
  if (!tokens.length) return false;
  const words = offerSearch.split(' ');
  return tokens.every((t) => words.some((w) => wordMatches(t, w)));
}
