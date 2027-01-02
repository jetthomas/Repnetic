import { expect, test } from 'vitest';
import library from '../foods.json';
import { COMMON_FOODS, popularFood, searchFoods, toLibrary, US_NAMES } from './commonFoods';
import { forGrams, mealName, mealNow, servingsOf } from './meals';
import { RECIPES, serving } from './recipes';
import { lowProteinHighFat, MEAL_IDEAS, SWAPS, swapsFor } from './swaps';
import targets from './targets';

// The Swift and Kotlin apps have the foods too, and work out targets, servings and searches themselves:
// a copy of the foods goes to each, and what this site makes of some examples to each app's tests.
// After changing any of it, write them again: npx vitest run src/appFoods.test.jsx -u
const row = ({ name, kcal, proteinG, carbsG, fatG }) => [name, kcal, proteinG, carbsG, fatG];
const lines = (rows) => `[\n${rows.map((r) => JSON.stringify(r)).join(',\n')}\n]`;
const all = toLibrary(library);

const foods = `{
"popular": ${lines(COMMON_FOODS.map((f) => [...row(f), f.grams]))},
"library": ${lines(all.map(row))},
"usNames": ${JSON.stringify(US_NAMES)},
"swaps": ${lines(
  SWAPS.map(([pattern, name]) => {
    const swap = popularFood(name);
    return { pattern: pattern.source, food: forGrams(swap, swap.grams) };
  }),
)},
"ideas": ${lines(MEAL_IDEAS)},
"recipes": ${lines(RECIPES)}
}
`;

const today = new Date(2026, 11, 30);
const me = {
  goal: 'lose',
  birthDate: '1990-05-17',
  sex: 'male',
  heightCm: 180,
  activity: 3,
  weightKg: 82.5,
};
const profiles = [
  me,
  { ...me, goal: 'maintain', sex: null },
  { ...me, goal: 'lean_bulk', sex: 'female', heightCm: 165.5, weightKg: 61.235 },
  { ...me, goal: 'bulk', birthDate: '1990-12-31' },
  { ...me, goal: null, birthDate: '1990-12-30' },
  { ...me, sex: 'female', heightCm: 150, weightKg: 45, activity: 1 }, // raised to 1,200
  { ...me, sex: null, heightCm: 150, weightKg: 45, activity: 1 }, // raised to 1,500
  { ...me, birthDate: '2010-01-05', activity: 2 }, // under 18: nothing taken off
  { ...me, weightKg: 300, kcalTarget: 1200 }, // protein only gets the room the fat leaves
  { ...me, weightKg: null, kcalTarget: 2150 },
  { ...me, proteinTargetG: 180, carbsTargetG: 220, fatTargetG: 70, kcalTarget: 900 },
  { ...me, activity: null },
  { ...me, weightKg: null },
];
const texts = [
  'b',
  'banana',
  'Eggs',
  'breast chick',
  'prawns',
  'porridge',
  'milk 2%',
  'oats',
  'zzzz',
  'big mac',
  'crème',
  'peas',
  'rice cak',
  '100% orange',
];
const logged = [
  { name: 'Cheddar (30 g)', kcal: 124, proteinG: 7, carbsG: 1, fatG: 10 },
  { name: 'Milk chocolate', kcal: 240, proteinG: 3, carbsG: 26, fatG: 14 },
  { name: 'Salmon', kcal: 206, proteinG: 22, carbsG: 0, fatG: 12 },
  { name: 'Butter', kcal: 72, proteinG: 0, carbsG: 0, fatG: 8 },
  { name: 'Fried thing', kcal: 300, proteinG: 4, carbsG: 20, fatG: 22 },
];
const cases = {
  today: '2026-12-30',
  recipes: [1, 0.5, 1.25, 2].flatMap((eaten) =>
    RECIPES.slice(0, 6).map((r) => ({ recipe: r.name, eaten, is: serving(r, eaten) })),
  ),
  targets: profiles.map((profile) => ({ profile, target: targets(profile, today) })),
  searches: texts.map((text) => {
    const found = searchFoods(text, all);
    return { text, foods: found.foods.map((f) => f.name), total: found.total };
  }),
  grams: [
    [popularFood('Banana'), 118],
    [popularFood('Oats'), 40, 'My oats (100 g)'],
    [popularFood('Egg'), 999, 'Egg (50 g)'],
  ].map(([food, grams, name]) => ({ food, grams, name, is: forGrams(food, grams, name) })),
  servings: [
    [logged[0], 1],
    [{ ...logged[1], name: 'Banana × 2', proteinG: 1.333 }, 2],
    [{ ...logged[1], name: 'x'.repeat(100) }, 12],
  ].map(([food, n]) => ({ food, n, is: servingsOf(food, n) })),
  mealNames: [
    ['Oats', 'Banana', 'Milk'],
    ['y'.repeat(60), 'z'.repeat(50), 'Egg'],
  ].map((names) => ({
    names,
    is: mealName(names.map((name) => ({ name }))),
  })),
  mealsNow: Array.from({ length: 24 }, (_, hour) => mealNow(hour)),
  swaps: {
    logged,
    low: logged.map(lowProteinHighFat),
    to: swapsFor(logged).map((s) => [s.food.name, s.swap.name]),
  },
};

test.each([
  ['swift', '../../Repnetic/Repnetic/foods.json', '../../Repnetic/RepneticTests/calories.json'],
  [
    'kotlin',
    '../../RepneticAndroid/app/src/main/res/raw/foods.json',
    '../../RepneticAndroid/app/src/test/resources/calories.json',
  ],
])(
  'the %s app has the foods and the calorie rules as they are here',
  async (app, copy, examples) => {
    await expect(foods).toMatchFileSnapshot(copy);
    await expect(`${JSON.stringify(cases, null, 1)}\n`).toMatchFileSnapshot(examples);
  },
);
