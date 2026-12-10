// Eingabe wie „Milch, 2 Butter, 500 g Hackfleisch“ in einzelne Artikel mit Menge zerlegen.
// Getrennt wird an Komma, Semikolon und Zeilenumbruch („Salz und Pfeffer“ bleibt ein Artikel, „1,5 kg“ auch).

const UNITS = 'x|×|stk\\.?|stück|g|gr|kg|ml|cl|l|ltr|liter|pck\\.?|pack|packung(?:en)?|pkg|dosen?|flaschen?|becher|bund|beutel|gläser|glas|kisten?|tüten?|netz|rollen?';
const QTY = new RegExp(`^(\\d+(?:[.,]\\d+)?|½|¼)\\s*(${UNITS})?\\.?\\s+(.+)$`, 'i');
const QTY_GLUED = new RegExp(`^(\\d+(?:[.,]\\d+)?)(${UNITS})\\s+(.+)$`, 'i'); // „500g Hack“

function capitalize(s) {
  return s.charAt(0).toLocaleUpperCase('de-DE') + s.slice(1);
}

export function parseItem(text) {
  const t = text.replace(/\s+/g, ' ').trim();
  if (!t) return null;
  const m = t.match(QTY_GLUED) || t.match(QTY);
  if (m && m[3].trim()) {
    const unit = (m[2] || '').toLowerCase();
    const quantity = unit === 'x' || unit === '×' || !unit ? m[1] : `${m[1]} ${m[2]}`;
    return { name: capitalize(m[3].trim()).slice(0, 100), quantity: quantity.slice(0, 30) };
  }
  return { name: capitalize(t).slice(0, 100), quantity: '' };
}

export function parseItems(text) {
  // Komma zwischen zwei Ziffern ist ein Dezimalkomma („1,5 kg“), kein Trenner.
  return String(text || '').split(/[;\n]+|(?<!\d),|,(?!\d)/).map(parseItem).filter(Boolean).slice(0, 50);
}

// Schlüssel zum Wiedererkennen: „ Milch “ und „milch“ sind derselbe Artikel.
export function itemKey(name) {
  return String(name || '').toLocaleLowerCase('de-DE').replace(/\s+/g, ' ').trim();
}
