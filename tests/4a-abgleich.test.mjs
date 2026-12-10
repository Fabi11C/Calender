// Logiktests: Welche Einkaufsartikel passen zu welchen Angeboten?
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalize, itemTokens, matchesItem } from '../src/offers/normalize.js';

const m = (item, offer) => matchesItem(itemTokens(item), normalize(offer));

test('Text vereinfachen', () => {
  assert.equal(normalize('Hähnchen-Brustfilet, 600 g'), 'haehnchen brustfilet 600 g');
  assert.equal(normalize('Straße  CAFÉ'), 'strasse cafe');
});

test('Artikel-Wörter ohne Mengen und Füllwörter', () => {
  assert.deepEqual(itemTokens('2 kg Äpfel'), ['aepfel']);
  assert.deepEqual(itemTokens('Milch 1,5%'), ['milch']);
  assert.deepEqual(itemTokens('Ei'), []); // zu kurz → kein Abgleich, vermeidet falsche Treffer
});

test('Passende Angebote', () => {
  assert.ok(m('Butter', 'Meersalzbutter 250 g PRESIDENT'));
  assert.ok(m('Milch', 'Frische Vollmilch 1 l'));
  assert.ok(m('Kaffee', 'Röstkaffee gemahlen 500 g'));
  assert.ok(m('Tomaten', 'Rispentomaten 500 g'));
  assert.ok(m('Tomate', 'Rispentomaten 500 g'));
  assert.ok(m('Äpfel', 'Äpfel Elstar 2 kg'));
  assert.ok(m('Hähnchen', 'Hähnchen-Brustfilet 600 g'));
  assert.ok(m('Eier', 'Freilandeier 10 Stück'));
  assert.ok(m('Nutella', 'Nuss-Nougat-Creme 750 g NUTELLA'));
  assert.ok(m('Gouda', 'Gouda jung in Scheiben'));
});

test('Keine falschen Treffer', () => {
  assert.ok(!m('Milch', 'Milchreis 500 g'));
  assert.ok(!m('Butter', 'Butterkekse 200 g'));
  assert.ok(!m('Brot', 'Brotaufstrich Paprika'));
  assert.ok(!m('Ei', 'Eis am Stiel'));
  assert.ok(!m('Rote Paprika', 'Paprika-Chips'));
  assert.ok(!m('Bananen', 'Ananas Stücke'));
  assert.ok(!m('Wein', 'Gulasch vom Schwein XXL 1 kg'));
  assert.ok(m('Wein', 'Glühwein 1 l'));
});
