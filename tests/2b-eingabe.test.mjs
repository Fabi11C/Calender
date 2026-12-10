// Logiktests: mehrere Artikel auf einmal eingeben.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseItems, parseItem, itemKey } from '../public/js/parse.js';

test('Mehrere Artikel mit Mengen', () => {
  assert.deepEqual(parseItems('Milch, 2 Butter, 500 g Hackfleisch'), [
    { name: 'Milch', quantity: '' },
    { name: 'Butter', quantity: '2' },
    { name: 'Hackfleisch', quantity: '500 g' },
  ]);
  assert.deepEqual(parseItems('1,5 kg Kartoffeln; 3x Joghurt\n6 Flaschen Wasser'), [
    { name: 'Kartoffeln', quantity: '1,5 kg' },
    { name: 'Joghurt', quantity: '3' },
    { name: 'Wasser', quantity: '6 Flaschen' },
  ]);
});

test('Sonderfälle', () => {
  assert.deepEqual(parseItem('500g Hack'), { name: 'Hack', quantity: '500 g' });
  assert.deepEqual(parseItem('salz und pfeffer'), { name: 'Salz und pfeffer', quantity: '' });
  assert.deepEqual(parseItem('7up'), { name: '7up', quantity: '' }, 'Zahl ohne Leerzeichen ist Teil des Namens');
  assert.deepEqual(parseItem('2'), { name: '2', quantity: '' });
  assert.deepEqual(parseItem('½ Bund Petersilie'), { name: 'Petersilie', quantity: '½ Bund' });
  assert.deepEqual(parseItems(' , ,Brot,, '), [{ name: 'Brot', quantity: '' }]);
  assert.equal(parseItems(Array(80).fill('A').join(',')).length, 50);
  assert.equal(itemKey('  Bio  Milch '), 'bio milch');
  assert.deepEqual(parseItems('Milch,Brot'), [{ name: 'Milch', quantity: '' }, { name: 'Brot', quantity: '' }]);
});
