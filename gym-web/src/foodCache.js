import { getRecentFood, getSavedMeals } from './api.js';
import { userIdOf } from './outbox.js';

// Recent foods and My foods as last downloaded, kept on this phone for the food sheet in offline mode
// (no token, so no download). Per member, because they're their own foods
const NAMES = ['recent-food', 'saved-meals'];
const key = (name, userId) => `${name}-${userId}`;

function kept(name, token, load) {
  const k = key(name, userIdOf(token));
  if (!token) return Promise.resolve(JSON.parse(localStorage.getItem(k)) ?? []);
  return load(token).then((list) => {
    localStorage.setItem(k, JSON.stringify(list));
    return list;
  });
}

export const loadRecentFood = (token) => kept(NAMES[0], token, getRecentFood);
export const loadSavedMeals = (token) => kept(NAMES[1], token, getSavedMeals);
export const forgetFoods = (userId) =>
  NAMES.forEach((name) => localStorage.removeItem(key(name, userId)));
