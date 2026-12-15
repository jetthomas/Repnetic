import { getRecentFood, getSavedMeals } from './api.js';
import { MEALS } from './meals.js';
import { userIdOf } from './outbox.js';

// Recent foods and My foods as last downloaded, kept on this phone for the food sheet in offline mode
// (no token, so no download). Per member, because they're their own foods. Recent foods per meal too
const recentName = (meal) => (meal ? `recent-food-${meal}` : 'recent-food');
const NAMES = ['saved-meals', recentName(), ...MEALS.map(([m]) => recentName(m))];
const key = (name, userId) => `${name}-${userId}`;
// Goes up on each forgetFoods, so a download already on its way can't keep a deleted member's foods.
// shortcut: this tab only; a download in another tab can still write them back after a delete
let forgets = 0;

function kept(name, token, load) {
  const k = key(name, userIdOf(token));
  if (!token) return Promise.resolve(JSON.parse(localStorage.getItem(k)) ?? []);
  const started = forgets;
  return load(token).then((list) => {
    if (started === forgets) localStorage.setItem(k, JSON.stringify(list));
    return list;
  });
}

// With a meal, only the foods logged to that meal (the food sheet's); without, every meal's
export const loadRecentFood = (token, meal) =>
  kept(recentName(meal), token, (t) => getRecentFood(t, meal));
export const loadSavedMeals = (token) => kept('saved-meals', token, getSavedMeals);
export function forgetFoods(userId) {
  forgets += 1;
  NAMES.forEach((name) => localStorage.removeItem(key(name, userId)));
}
