import { getExercises } from './api.js';
import { userIdOf } from './outbox.js';

// The exercise library as last downloaded, kept on this phone for when there's no signal.
// Per member, because it holds their own exercises too
const key = (userId) => `exercises-${userId}`;

export const keptExercises = (userId) => JSON.parse(localStorage.getItem(key(userId)) ?? 'null');
export const keepExercises = (userId, list) =>
  localStorage.setItem(key(userId), JSON.stringify(list));
export const forgetExercises = (userId) => localStorage.removeItem(key(userId));

// The whole library (about 900 exercises, the member's own included), kept for next time. With no
// signal, the copy kept last time; with none kept either, the download's error
export function loadLibrary(token) {
  const me = userIdOf(token);
  return getExercises(token).then(
    (list) => {
      keepExercises(me, list);
      return list;
    },
    (err) => keptExercises(me) ?? Promise.reject(err),
  );
}
