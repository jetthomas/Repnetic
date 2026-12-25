import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { COMMON_FOODS, searchFoods, toLibrary } from './commonFoods.js';

const names = (text, library) => searchFoods(text, library).foods.map((f) => f.name);
const ROWS = JSON.parse(readFileSync(new URL('../foods.json', import.meta.url), 'utf8'));

test('popular foods are found from their first letters, a later word, or a plural', () => {
  assert.equal(names('ban')[0], 'Banana');
  assert.equal(names('  BANANA ')[0], 'Banana', 'any case, spaces trimmed');
  assert.deepEqual(
    names('eggs'),
    ['Egg', 'Egg noodles, cooked', 'Egg white', 'Fried egg'],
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

test('the library finds dishes, words in any order and UK names, after the popular foods', () => {
  const library = toLibrary(ROWS);
  assert.equal(names('lasagne', library)[0], 'Lasagna with meat');
  assert.deepEqual(names('meat lasag', library), names('lasagna meat', library));
  assert.ok(names('yogh', library).some((n) => n.includes('ogurt')));
  assert.deepEqual(names('prawns', library).slice(0, 2), ['Prawns, cooked', 'Shrimp']);
  assert.equal(names('chicken', library)[0], 'Chicken breast, cooked', 'popular first');
  assert.equal(names('banana', library).filter((n) => n === 'Banana').length, 1, 'never twice');
  const { foods, total } = searchFoods('pizza', library);
  assert.ok(foods.length === 5 && total > 100);
  assert.deepEqual(searchFoods('qwertyuiop', library), { foods: [], total: 0 });
  assert.deepEqual(searchFoods('--', library), { foods: [], total: 0 });
});

test('every library food fits the food form and the API', () => {
  assert.ok(ROWS.length > 9000);
  assert.equal(new Set(ROWS.map(([name]) => name.toLowerCase())).size, ROWS.length, 'names unique');
  for (const [name, kcal, ...macros] of ROWS) {
    assert.ok(name && `${name} (999 g)`.length <= 100, name);
    assert.ok(Number.isInteger(kcal) && kcal >= 0 && kcal <= 902, name);
    assert.ok(macros.length === 3 && macros.every((g) => g >= 0 && g <= 100), name);
  }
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
