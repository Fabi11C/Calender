// BEISPIELDATEN – keine echten Angebote. Nur für die lokale Entwicklung oder falls die
// echte Quelle ausfällt und OFFERS_SOURCE=beispiel gesetzt ist.
import { addDays } from '../recurrence.js';

export function sampleOffers(today) {
  const mon = addDays(today, -((new Date(today + 'T00:00:00Z').getUTCDay() + 6) % 7));
  const sat = addDays(mon, 5);
  const rows = [
    ['Frische Vollmilch 1 l', 'BEISPIEL', 0.99, 1.15, '1 l', 0.99, 'l', 'zuivel-eieren'],
    ['Deutsche Markenbutter 250 g', 'BEISPIEL', 1.79, 2.19, '250 g', 7.16, 'kg', 'zuivel-eieren'],
    ['Freilandeier 10 Stück', 'BEISPIEL', 2.49, null, '10 Stück', null, null, 'zuivel-eieren'],
    ['Bananen 1 kg', 'BEISPIEL', 1.29, 1.69, '1 kg', 1.29, 'kg', 'groente-fruit'],
    ['Rispentomaten 500 g', 'BEISPIEL', 1.49, null, '500 g', 2.98, 'kg', 'groente-fruit'],
    ['Äpfel Elstar 2 kg', 'BEISPIEL', 2.99, 3.49, '2 kg', 1.50, 'kg', 'groente-fruit'],
    ['Hähnchen-Brustfilet 600 g', 'BEISPIEL', 5.99, 7.49, '600 g', 9.98, 'kg', 'vlees'],
    ['Spaghetti 500 g', 'BEISPIEL', 0.79, null, '500 g', 1.58, 'kg', 'pasta-rijst-wereldkeuken'],
    ['Röstkaffee gemahlen 500 g', 'BEISPIEL', 4.99, 5.99, '500 g', 9.98, 'kg', 'koffie-thee'],
    ['Gouda jung in Scheiben 400 g', 'BEISPIEL', 2.69, null, '400 g', 6.73, 'kg', 'kaas'],
    ['Vollkorntoast 500 g', 'BEISPIEL', 1.09, null, '500 g', 2.18, 'kg', 'brood-bakkerij'],
    ['Mineralwasser 6 x 1,5 l', 'BEISPIEL', 1.74, 2.34, '9 l', 0.19, 'l', 'frisdrank'],
  ];
  return rows.map(([name, brand, price, originalPrice, quantity, unitPrice, unit, category], i) => ({
    id: `beispiel_${i}_${mon}`,
    name, brand, price, originalPrice, quantity, unitPrice, unit, category,
    validFrom: mon, validUntil: sat, validUntilEstimated: false, productUrl: null,
  }));
}
