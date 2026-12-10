// Welche Händler die App kennt und woher ihre Angebote kommen.
// Edeka später ergänzen: eigene Abruffunktion schreiben (gleiches Rückgabeformat wie
// fetchPrijsProfeet) und hier einen Eintrag hinzufügen, z. B.
//   { id: 'edeka', name: 'Edeka', fetch: (env) => fetchEdeka(env), attribution: { ... } }
// Hinweis: Die PrijsProfeet-API liefert (Stand 12/2026) kein Edeka.
import { fetchPrijsProfeet } from './prijsprofeet.js';

export const PRIJSPROFEET = { label: 'PrijsProfeet', url: 'https://www.prijsprofeet.de' };

// needsKey: Diese Märkte liefert PrijsProfeet nur mit kostenlosem Schlüssel (Secret PRIJSPROFEET_API_KEY).
const pp = (id, name, needsKey, note) => ({ id, name, needsKey, note, fetch: (env) => fetchPrijsProfeet(env, id), attribution: PRIJSPROFEET });

export const RETAILERS = [
  pp('aldi_sued', 'Aldi Süd', false),
  pp('aldi_nord', 'Aldi Nord', true, 'Nur im Norden und Westen Deutschlands.'),
  pp('netto_de', 'Netto (Scottie)', true, 'Die Netto-Kette von Salling, vor allem im Nordosten, nicht Netto Marken-Discount.'),
  pp('denns', "denn's Biomarkt", true),
];

export const hasKey = (env) => !!env.PRIJSPROFEET_API_KEY;
export const available = (env, r) => !r.needsKey || hasKey(env) || env.OFFERS_SOURCE === 'beispiel';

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
