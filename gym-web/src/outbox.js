import { useSyncExternalStore } from 'react';
import { addFood, createWorkout } from './api.js';
import { readKept } from './phoneStore.js';

// Finished workouts, and foods logged with no signal, that haven't reached the server yet. They stay
// in this browser until they do, so neither is lost. Each item holds a `workout` or a `food`; the
// functions below that take a `kind` ('workout' or 'food') do both when it's left out
// shortcut: localStorage (about 5 MB, plenty for workouts); move to IndexedDB if saves ever get big
const KEY = 'outbox';

// The member's id, read from the login token: its middle part is base64url JSON.
// With no token (opened offline) it's the member who last signed in with "Stay logged in"
export const userIdOf = (token) =>
  token
    ? JSON.parse(atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).sub
    : localStorage.getItem('user-id');

// Remembers who signed in with "Stay logged in", for userIdOf above; null forgets them
export const rememberUser = (token) =>
  token ? localStorage.setItem('user-id', userIdOf(token)) : localStorage.removeItem('user-id');

const read = () => readKept(KEY) ?? [];

// Throws when the phone is full
function write(items) {
  localStorage.setItem(KEY, JSON.stringify(items));
  // Tells useWaiting (below) to count again
  window.dispatchEvent(new Event('outbox'));
}

const mine = (token) => read().filter((i) => i.userId === userIdOf(token));
// The server stores each clientId once
const idOf = (i) => (i.workout ?? i.food).clientId;

// The server's way to tell a workout finished on two devices, whose sets are put together, from the same
// save sent twice, which adds nothing
export const withSaveId = (workout) => ({ saveId: crypto.randomUUID(), ...workout });

// Each save is tagged with who made it, so a shared phone can't upload it to someone else's account.
// `draft` is the workout as the workout screen had it, so a refused one can be reopened there (reopen)
export function queue(token, workout, draft) {
  write([...read(), { userId: userIdOf(token), workout: withSaveId(workout), draft }]);
}

// A food logged in offline mode: { date, meal, name, kcal, proteinG, carbsG, fatG }
export function queueFood(token, food) {
  write([...read(), { userId: userIdOf(token), food: { clientId: crypto.randomUUID(), ...food } }]);
}

let flushing = false;
// The next try after no signal or a busy server: gym signal can be weak without ever going
// offline, so the 'online' event that would send them never fires
let retry;
const RETRY_MS = 30_000;
// The token of the latest flush: the retry sends with it, not with the one that failed, which may
// have been swapped for a fresh one or signed out since
let session = null;
// A flush was asked for while one was running, e.g. Finish while the app-open flush waits on bad signal
let again = false;
// When each kind may be sent again after a 429 ({ workout: ms }). The server counts workouts and foods
// apart, so a throttled workout mustn't hold up the foods behind it
let heldUntil = {};

// Sends this member's waiting workouts and foods, oldest first. Safe to call as often as you like:
// the server stores each clientId once, however many times it arrives
export async function flush(token, send = createWorkout, sendFood = addFood) {
  // Offline mode has no token; the next real login sends them
  if (!token) return;
  session = token;
  if (flushing) {
    again = true;
    return;
  }
  flushing = true;
  try {
    // With the latest token each pass: one that came while sending (a fresh login) was left in `session`
    do {
      again = false;
      await sendWaiting(session, send, sendFood);
    } while (again && session);
  } finally {
    flushing = false;
  }
}

// Signing out: no retry may send with the old token
export function endSession() {
  clearTimeout(retry);
  session = null;
  heldUntil = {};
}

async function sendWaiting(token, send, sendFood) {
  const later = () => {
    clearTimeout(retry);
    retry = setTimeout(() => flush(session, send, sendFood), RETRY_MS);
  };
  // Kinds held after a 429 stay held to the end of this pass, even if the hold runs out partway:
  // the first one skipped must go before the ones behind it, so the next pass starts it again
  const now = Date.now();
  const held = new Set(Object.keys(heldUntil).filter((k) => heldUntil[k] > now));
  for (const item of mine(token).filter((i) => !i.error)) {
    // Signed out or a new login since this pass began: nothing more goes with this token
    if (session !== token) return;
    const clientId = idOf(item);
    const kind = item.food ? 'food' : 'workout';
    if (held.has(kind)) continue;
    try {
      await (item.food ? sendFood(token, item.food) : send(token, item.workout));
      write(read().filter((i) => idOf(i) !== clientId));
    } catch (err) {
      // Too many tries: only this kind waits, and the others go on
      if (err.status === 429) {
        heldUntil[kind] = Date.now() + RETRY_MS;
        held.add(kind);
        later();
        continue;
      }
      // No signal or a server error: these can heal, so leave everything for the next try
      if (!err.status || err.status >= 500) {
        later();
        return;
      }
      // An expired login: the new token's flush (App.jsx) sends them
      if (err.status === 401) return;
      // Any other 4xx (400, 422) = the server will never accept it, so stop retrying but keep it
      // until the member discards it (drop, below)
      write(read().map((i) => (idOf(i) === clientId ? { ...i, error: err.message } : i)));
    }
  }
}

// Whether a finished workout is still here: 'refused' by the server, 'waiting' to go, or false
export function isWaiting(token, clientId) {
  const item = mine(token).find((i) => i.workout && idOf(i) === clientId);
  return !!item && (item.error ? 'refused' : 'waiting');
}

// Deletes this member's workouts (or foods) that the server refused
export function drop(token, kind) {
  const me = userIdOf(token);
  write(read().filter((i) => !(i.error && i.userId === me && (!kind || i[kind]))));
}

// Hands this member's first refused workout to `save` (which makes it the workout in progress again,
// to fix and finish) and only then takes it out of the outbox, so it's never lost in between.
// False when there's none, or it was queued before drafts were kept with it
export function reopen(token, save) {
  const me = userIdOf(token);
  const item = read().find((i) => i.error && i.workout && i.userId === me);
  if (!item?.draft) return false;
  save(item.draft);
  write(read().filter((i) => idOf(i) !== idOf(item)));
  return true;
}

// Deletes everything this member has waiting, for when their account is deleted
export function forget(token) {
  const me = userIdOf(token);
  write(read().filter((i) => i.userId !== me));
}

// Calls onChange each time the outbox changes: a workout or food queued, sent, refused or dropped.
// Returns the function that stops it
export const onOutboxChange = (onChange) => {
  window.addEventListener('outbox', onChange);
  return () => window.removeEventListener('outbox', onChange);
};

// Why the server refused a waiting workout (or food), or '' when none was refused
export const useRefused = (token, kind) =>
  useSyncExternalStore(
    onOutboxChange,
    () => mine(token).find((i) => i.error && (!kind || i[kind]))?.error ?? '',
  );

// How many of this member's workouts (or foods) are still waiting; re-renders the component when that
// changes. Refused ones aren't counted: they never upload (useRefused shows them instead)
export const useWaiting = (token, kind) =>
  useSyncExternalStore(
    onOutboxChange,
    () => mine(token).filter((i) => !i.error && (!kind || i[kind])).length,
  );

// This member's foods still waiting, as logged; re-renders the component when they change
export function useWaitingFoods(token) {
  // The stored text, not a new list each time: React compares it to tell whether anything changed
  useSyncExternalStore(onOutboxChange, () => localStorage.getItem(KEY));
  return mine(token)
    .filter((i) => i.food && !i.error)
    .map((i) => i.food);
}
