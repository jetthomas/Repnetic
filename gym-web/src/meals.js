import { getFood } from './api.js';
import { addDays } from './week.js';
import { t } from './text.js';

// The four meals of a day, as the API stores them and as the screens show them
export const MEALS = [
  ['breakfast', t('meals.breakfast')],
  ['lunch', t('meals.lunch')],
  ['dinner', t('meals.dinner')],
  ['snacks', t('meals.snacks')],
];

export const mealLabel = (meal) => MEALS.find(([m]) => m === meal)[1];

// The meal it's most likely time for: what the dashboard's "Add food" logs to
export const mealNow = (hour = new Date().getHours()) =>
  hour < 11 ? 'breakfast' : hour < 16 ? 'lunch' : hour < 21 ? 'dinner' : 'snacks';

// The Calories screen's day: { date, entries, before }. The day before too, so "Copy previous day"
// only shows on a meal that has something to copy; it's only for that button, so if it fails the
// day still loads, without the button. Here so hovering the Calories tab can load it (NavBar.jsx)
export const loadDay = (token, date) =>
  Promise.all([getFood(token, date), getFood(token, addDays(date, -1)).catch(() => [])]).then(
    ([entries, before]) => ({ date, entries, before }),
  );

// One field (kcal, proteinG...) added up over a list of logged foods
export const total = (foods, field) => foods.reduce((sum, f) => sum + f[field], 0);

// A scanned food (the API gives it per 100 g) as `grams` of it: what the food form fills in.
// Whole numbers, as the form takes them. The name keeps anything the member typed and says how much:
// "Oats (100 g)" -> "Oats (40 g)"
export function forGrams(per100, grams, name = per100.name) {
  const part = (n) => Math.round((n * grams) / 100);
  return {
    name: `${name.replace(/ \(\d+ g\)$/, '')} (${grams} g)`,
    kcal: part(per100.kcal),
    proteinG: part(per100.proteinG),
    carbsG: part(per100.carbsG),
    fatG: part(per100.fatG),
  };
}

// A food's name for `n` servings of it, cut to fit the API's 100 characters: "Banana" -> "Banana × 2".
// One already "× 2" becomes "× 4", as each of its servings was two
export function servingsName(name, n) {
  if (n === 1) return name;
  const [, base, had] = name.match(/^(.*) × (\d+)$/) ?? [null, name, 1];
  const suffix = ` × ${had * n}`;
  return base.slice(0, 100 - suffix.length) + suffix;
}

// `n` servings of a food, as one entry with the totals: what Add food logs with Servings above 1.
// Whole calories, as the API takes them
export function servingsOf(food, n) {
  if (n === 1) return food;
  const g = (x) => Math.round(x * n * 100) / 100;
  return {
    ...food,
    name: servingsName(food.name, n),
    kcal: Math.round(food.kcal * n),
    proteinG: g(food.proteinG),
    carbsG: g(food.carbsG),
    fatG: g(food.fatG),
  };
}

// The three macros, as the API names them and as the screens label them
export const MACROS = [
  [t('meals.protein'), 'proteinG'],
  [t('meals.carbs'), 'carbsG'],
  [t('meals.fat'), 'fatG'],
];

// "Oats, Banana, Milk": a saved meal's name from its foods, as many as fit in the API's 100 characters
export function mealName(foods) {
  let name = foods[0].name;
  for (const f of foods.slice(1)) {
    const next = `${name}, ${f.name}`;
    if (next.length > 100) break;
    name = next;
  }
  return name;
}
