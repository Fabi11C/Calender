// Welche Händler die App kennt und woher ihre Angebote kommen.
// Edeka später ergänzen: eigene Abruffunktion schreiben (gleiches Rückgabeformat wie
// fetchPrijsProfeet) und hier einen Eintrag hinzufügen, z. B.
//   { id: 'edeka', name: 'Edeka', fetch: (env) => fetchEdeka(env), attribution: { ... } }
// Hinweis: Die PrijsProfeet-API liefert (Stand 12/2026) kein Edeka.
import { fetchPrijsProfeet } from './prijsprofeet.js';

export const PRIJSPROFEET = { label: 'PrijsProfeet', url: 'https://www.prijsprofeet.de' };

export const RETAILERS = [
  { id: 'aldi_sued', name: 'Aldi Süd', fetch: (env) => fetchPrijsProfeet(env, 'aldi_sued'), attribution: PRIJSPROFEET },
];

export const CATEGORIES = {
  'zuivel-eieren': 'Milchprodukte & Eier',
  kaas: 'Käse',
  'groente-fruit': 'Obst & Gemüse',
  vlees: 'Fleisch & Wurst',
  vis: 'Fisch',
  'brood-bakkerij': 'Brot & Backwaren',
  ontbijt: 'Frühstück',
  'pasta-rijst-wereldkeuken': 'Nudeln & Reis',
  'soepen-conserven-sauzen': 'Konserven & Saucen',
  'snoep-koek-chips': 'Süßes & Snacks',
  diepvries: 'Tiefkühl',
  'koffie-thee': 'Kaffee & Tee',
  frisdrank: 'Getränke',
  bier: 'Bier',
  wijn: 'Wein',
  'sterke-drank': 'Spirituosen',
  drogisterij: 'Drogerie',
  huisdier: 'Tierbedarf',
  baby: 'Baby',
  huishouden: 'Haushalt',
  overig: 'Sonstiges',
};
export const categoryName = (c) => CATEGORIES[c] || 'Sonstiges';
