import { test } from 'node:test';
import assert from 'node:assert/strict';
import { COMMON_FOODS, matchFoods } from './commonFoods.js';

const names = (text) => matchFoods(text).map((f) => f.name);

test('popular foods are found from their first letters, a later word, or a plural', () => {
  assert.equal(names('ban')[0], 'Banana');
  assert.equal(names('  BANANA ')[0], 'Banana', 'any case, spaces trimmed');
  assert.deepEqual(
    names('eggs'),
    ['Egg', 'Egg noodles, cooked', 'Egg white'],
    'the name itself first',
  );
  assert.deepEqual(names('breast'), [
    'Chicken breast, cooked',
    'Chicken breast, raw',
    'Turkey breast, cooked',
  ]);
  assert.deepEqual(names('date'), ['Medjool date']);
});

test('one letter, or nothing like a popular food, suggests nothing', () => {
  assert.deepEqual(names('b'), []);
  assert.deepEqual(names(''), []);
  assert.deepEqual(names('banana bread'), []);
});

test("each food's calories are about 4 per g of protein and carbs and 9 per g of fat, so no column is swapped", () => {
  for (const f of COMMON_FOODS) {
    const fromMacros = 4 * f.proteinG + 4 * f.carbsG + 9 * f.fatG;
    assert.ok(Math.abs(fromMacros - f.kcal) <= Math.max(15, 0.25 * f.kcal), f.name);
  }
});

test('each food fits the food form: a portion of 1 to 999 g, and room for " (999 g)" in the name', () => {
  assert.equal(new Set(COMMON_FOODS.map((f) => f.name)).size, COMMON_FOODS.length, 'names unique');
  for (const f of COMMON_FOODS) {
    assert.ok(Number.isInteger(f.grams) && f.grams >= 1 && f.grams <= 999, f.name);
    assert.ok(`${f.name} (999 g)`.length <= 100, f.name);
  }
});
