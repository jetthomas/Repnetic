import { useSyncExternalStore } from 'react';
import { createWorkout } from './api.js';

// Finished workouts that haven't reached the server yet. They stay in this browser until they do,
// so a workout finished with no signal is never lost.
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

function read() {
  try {
    return JSON.parse(localStorage.getItem(KEY)) ?? [];
  } catch {
    return [];
  }
}

function write(items) {
  localStorage.setItem(KEY, JSON.stringify(items));
  // Tells useWaiting (below) to count again
  window.dispatchEvent(new Event('outbox'));
}

const mine = (token) => read().filter((i) => i.userId === userIdOf(token));

// Each save is tagged with who made it, so a shared phone can't upload it to someone else's account.
// `draft` is the workout as the workout screen had it, so a refused one can be reopened there (reopen)
export function queue(token, workout, draft) {
  write([...read(), { userId: userIdOf(token), workout, draft }]);
}

let flushing = false;
// A flush was asked for while one was running, e.g. Finish while the app-open flush waits on bad signal
let again = false;

// Sends this member's waiting workouts, oldest first. Safe to call as often as you like:
// the server stores each clientId once, however many times it arrives
export async function flush(token, send = createWorkout) {
  // Offline mode has no token; the next real login sends them
  if (!token) return;
  if (flushing) {
    again = true;
    return;
  }
  flushing = true;
  try {
    do {
      again = false;
      await sendWaiting(token, send);
    } while (again);
  } finally {
    flushing = false;
  }
}

async function sendWaiting(token, send) {
  for (const item of mine(token).filter((i) => !i.error)) {
    const { clientId } = item.workout;
    try {
      await send(token, item.workout);
      write(read().filter((i) => i.workout.clientId !== clientId));
    } catch (err) {
      // No signal, a server error, an expired login or too many tries: these can heal,
      // so leave everything for the next try
      if (!err.status || err.status >= 500 || err.status === 401 || err.status === 429) return;
      // Any other 4xx (400, 422) = the server will never accept it, so stop retrying but keep it
      // until the member discards it (drop, below)
      write(
        read().map((i) => (i.workout.clientId === clientId ? { ...i, error: err.message } : i)),
      );
    }
  }
}

// Deletes this member's workouts that the server refused
export function drop(token) {
  const me = userIdOf(token);
  write(read().filter((i) => !(i.error && i.userId === me)));
}

// Hands this member's first refused workout to `save` (which makes it the workout in progress again,
// to fix and finish) and only then takes it out of the outbox, so it's never lost in between.
// False when there's none, or it was queued before drafts were kept with it
export function reopen(token, save) {
  const me = userIdOf(token);
  const item = read().find((i) => i.error && i.userId === me);
  if (!item?.draft) return false;
  save(item.draft);
  write(read().filter((i) => i.workout.clientId !== item.workout.clientId));
  return true;
}

// Deletes everything this member has waiting, for when their account is deleted
export function forget(token) {
  const me = userIdOf(token);
  write(read().filter((i) => i.userId !== me));
}

// Calls onChange each time the outbox changes: a workout queued, sent, refused or dropped.
// Returns the function that stops it
export const onOutboxChange = (onChange) => {
  window.addEventListener('outbox', onChange);
  return () => window.removeEventListener('outbox', onChange);
};

// Why the server refused a waiting workout, or '' when none was refused
export const useRefused = (token) =>
  useSyncExternalStore(onOutboxChange, () => mine(token).find((i) => i.error)?.error ?? '');

// How many of this member's workouts are still waiting; re-renders the component when that changes.
// Refused ones aren't counted: they never upload (useRefused shows them instead)
export const useWaiting = (token) =>
  useSyncExternalStore(onOutboxChange, () => mine(token).filter((i) => !i.error).length);
