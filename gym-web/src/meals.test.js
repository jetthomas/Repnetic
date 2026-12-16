import assert from 'node:assert/strict';
import { test } from 'node:test';
import { forGrams, mealName, servingsOf } from './meals.js';

const foods = (...names) => names.map((name) => ({ name }));

test('a saved meal is named after its foods', () => {
  assert.equal(mealName(foods('Oats')), 'Oats');
  assert.equal(mealName(foods('Oats', 'Banana', 'Milk')), 'Oats, Banana, Milk');
});

test('the name stops at the last food that fits in 100 characters', () => {
  const long = 'x'.repeat(95);
  assert.equal(mealName(foods(long, 'Eggs', 'Toast')), long);
  assert.equal(mealName(foods('Oats', long)), 'Oats');
});

const oats = { name: 'Oats (100 g)', kcal: 389, proteinG: 16.9, carbsG: 66.3, fatG: 6.9 };

test('a scanned food per 100 g is scaled to the grams eaten', () => {
  assert.deepEqual(forGrams(oats, 40), {
    name: 'Oats (40 g)',
    kcal: 156,
    proteinG: 7,
    carbsG: 27,
    fatG: 3,
  });
  assert.equal(forGrams(oats, 250).kcal, 973);
});

test('changing the grams keeps a name the member typed over', () => {
  assert.equal(forGrams(oats, 60, 'Porridge oats (40 g)').name, 'Porridge oats (60 g)');
  assert.equal(forGrams(oats, 60, 'My oats').name, 'My oats (60 g)');
});

test('servings multiply a food into one entry, named for how many', () => {
  const banana = { name: 'Banana', kcal: 105, proteinG: 1.3, carbsG: 27, fatG: 0.4 };
  assert.equal(servingsOf(banana, 1), banana, 'one serving is the food as it is');
  assert.deepEqual(servingsOf(banana, 3), {
    name: 'Banana × 3',
    kcal: 315,
    proteinG: 3.9,
    carbsG: 81,
    fatG: 1.2,
  });
  assert.equal(servingsOf({ ...banana, name: 'Banana × 2' }, 2).name, 'Banana × 4');
  assert.equal(servingsOf({ ...banana, kcal: 33 }, 2).kcal, 66);
  const long = servingsOf({ ...banana, name: 'x'.repeat(100) }, 12).name;
  assert.equal(long.length, 100, "still fits the API's 100 characters");
  assert.ok(long.endsWith(' × 12'));
});
