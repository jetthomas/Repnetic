import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MEALS } from './meals.js';
import { RECIPES, serving } from './recipes.js';

test('every recipe is high in protein, for a real meal, and has a method', () => {
  const meals = MEALS.map(([m]) => m);
  for (const r of RECIPES) {
    const s = serving(r);
    assert.ok((4 * s.proteinG) / s.kcal >= 0.3, `${r.name}: under 30% of its kcal from protein`);
    assert.ok(meals.includes(r.meal), r.name);
    assert.ok(r.servings >= 1 && r.method.length > 0, r.name);
    // As the API caps a recipe's name, so a copy of one saves
    assert.ok(r.name.length <= 80, r.name);
  }
  // Every meal has a few to pick from
  for (const m of meals) assert.ok(RECIPES.filter((r) => r.meal === m).length >= 2, m);
});

test('a serving is the totals divided by the servings made, as one food', () => {
  const recipe = {
    name: 'Chicken pasta',
    servings: 4,
    foods: [
      { name: 'Chicken', kcal: 500, proteinG: 90, carbsG: 0, fatG: 10 },
      { name: 'Pasta', kcal: 701, proteinG: 25, carbsG: 140.3, fatG: 5 },
    ],
  };
  assert.deepEqual(serving(recipe), {
    name: 'Chicken pasta (1 serving)',
    kcal: 300,
    proteinG: 28.8,
    carbsG: 35.1,
    fatG: 3.8,
  });
  assert.equal(serving(recipe, 2).name, 'Chicken pasta (2 servings)');
  assert.equal(serving(recipe, 2).kcal, 601);
  assert.equal(serving(recipe, 0.5).name, 'Chicken pasta (0.5 servings)');
});
