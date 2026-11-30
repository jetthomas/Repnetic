import { test } from 'node:test';
import assert from 'node:assert/strict';
import { forGrams, total } from './meals.js';
import { COMMON_FOODS } from './commonFoods.js';
import { lowProteinHighFat, MEAL_IDEAS, swapsFor } from './swaps.js';

// A popular food as the Add food sheet logs it
const logged = (name, grams, extra = {}) => ({
  ...forGrams(
    COMMON_FOODS.find((f) => f.name === name),
    grams,
  ),
  ...extra,
});

test('low protein and high fat: cheddar, nuts and chocolate are; lean food and small amounts are not', () => {
  for (const [name, grams] of [
    ['Cheddar', 30],
    ['Peanut butter', 32],
    ['Almonds', 30],
    ['Dark chocolate, 70-85%', 20],
    ['Beef mince, 20% fat, raw', 100],
  ])
    assert.equal(lowProteinHighFat(logged(name, grams)), true, name);
  for (const [name, grams] of [
    ['Salmon, cooked', 100],
    ['Egg', 100],
    ['Chicken thigh, cooked', 100],
    ['Butter', 10], // 72 kcal: too little to bother
    ['Banana', 118],
  ])
    assert.equal(lowProteinHighFat(logged(name, grams)), false, name);
});

test('a swap is like for like, picked from the name, at its usual portion', () => {
  const swaps = swapsFor([
    logged('Cheddar', 30, { id: 1 }),
    logged('Peanut butter', 32, { id: 2 }),
    logged('Beef mince, 20% fat, raw', 100, { id: 3 }),
    logged('Salmon, cooked', 100, { id: 4 }), // not low in protein
    { id: 5, name: 'Mystery bake', kcal: 300, proteinG: 3, carbsG: 30, fatG: 18 }, // no swap known
  ]);
  assert.deepEqual(
    swaps.map(({ food, swap }) => [food.id, swap.name]),
    [
      [1, 'Cottage cheese (100 g)'],
      [2, 'Greek yogurt, fat-free (170 g)'],
      [3, 'Beef mince, 5% fat, raw (100 g)'],
    ],
  );
  for (const { food, swap } of swaps)
    assert.ok(swap.proteinG / swap.kcal > food.proteinG / food.kcal);
});

test('every meal idea is made of popular foods and gets at least 30% of its calories from protein', () => {
  assert.equal(MEAL_IDEAS.length, 4);
  for (const idea of MEAL_IDEAS) {
    assert.ok(
      idea.foods.every((f) => f.kcal >= 0 && /\(\d+ g\)$/.test(f.name)),
      idea.name,
    );
    assert.ok((4 * total(idea.foods, 'proteinG')) / total(idea.foods, 'kcal') >= 0.3, idea.name);
  }
});
