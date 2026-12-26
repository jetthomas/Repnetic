import { useSyncExternalStore } from 'react';
import { deleteDraft, getDraft, putDraft } from './api';
import { clearDraft, draftText, loadDraft, parseDraft, saveDraft } from './Draft';
import { flush, isWaiting, onOutboxChange, queue, userIdOf } from './outbox';
import { readKept as read } from './phoneStore';
import { cancelRestEnd } from './restAlert';
import { toWorkout } from './workout';
import { t } from './text.js';

// The workout in progress on the member's other devices (KAN-17). This device's own copy (Draft.jsx) is
// what the app runs on, so all of this can fail and nothing stops working. Each change goes to the
// server a moment later; coming back to the app fetches what another device did meanwhile

// What the server and this device last agreed on: { id, version, body, from }. `body` is the draft as
// text, to tell what changed here since; `from`: it was started on another device
const syncedKey = (userId) => `draft-synced-${userId}`;
// The ids of workouts discarded here that the server may not know about yet
const goneKey = (userId) => `draft-gone-${userId}`;
const write = (key, value) => localStorage.setItem(key, JSON.stringify(value));
const syncedFor = (userId, id) => {
  const synced = read(syncedKey(userId));
  return synced?.id === id ? synced : null;
};
// Whether two drafts, as text, are the same workout: parseDraft can put its fields in another order
const alike = (a, b) =>
  a === b || (!!a && JSON.stringify(parseDraft(a)) === JSON.stringify(parseDraft(b)));
export const startedElsewhere = (userId, draft) => !!syncedFor(userId, draft.clientId)?.from;

const ticked = (draft) => draft.exercises.flatMap((e) => e.sets).filter((s) => s.done);
// A tick is known by its time, so it's still the same one after a set above it is removed
const tickTimes = (draft) => new Set(draft ? ticked(draft).map((s) => s.doneAt) : []);
const newTicks = (draft, base) => {
  const old = tickTimes(base);
  return ticked(draft).filter((s) => !old.has(s.doneAt));
};

// Both devices changed the same workout: this one's copy, plus the sets ticked on the other since
// `base` (null = not known). A set ticked on both was the same set, so this one's stays
export function merge(mine, theirs, base) {
  const known = new Set([...tickTimes(base), ...tickTimes(mine)]);
  const exercises = [...mine.exercises];
  for (const e of theirs.exercises) {
    const fresh = (s) => s.done && !known.has(s.doneAt);
    if (!e.sets.some(fresh)) continue;
    const at = exercises.findIndex((x) => x.added === e.added);
    if (at === -1) {
      exercises.push(e);
      continue;
    }
    const sets = [...exercises[at].sets];
    e.sets.forEach((s, j) => {
      if (!fresh(s)) return;
      if (!sets[j]) sets.push(s);
      else if (!sets[j].done) sets[j] = s;
    });
    exercises[at] = { ...exercises[at], sets };
  }
  return { ...mine, exercises };
}

// What to do with the server's answer. `base`: this device's draft as last agreed, null if the server
// never had it. `found`: { theirs, finished, discarded }, the last two about this device's own
export function decide(mine, base, { theirs, finished, discarded }) {
  if (!mine) return theirs ? 'take' : 'nothing';
  if (theirs?.clientId === mine.clientId) return 'same';
  // Another one in its place on the server means it ended there too
  if (finished || discarded || (base && theirs))
    return newTicks(mine, base).length ? 'late' : 'end';
  if (!theirs) return 'send';
  if (ticked(mine).length === 0) return 'take';
  return ticked(theirs).length === 0 ? 'replace' : 'two';
}

// What the screens show. checked: the server has answered (or can't), so no workout here means none
// anywhere. note: for the dashboard; toast: { text, at }, for the workout. ask: a question only the
// member can answer (DraftAsk.jsx). phoneFull: the workout can't be kept on this phone
const QUIET = { checked: true, note: '', toast: null, ask: null, phoneFull: false };
let news = QUIET;
function tell(patch) {
  news = { ...news, ...patch };
  window.dispatchEvent(new Event('draft'));
}
const onNews = (onChange) => {
  window.addEventListener('draft', onChange);
  return () => window.removeEventListener('draft', onChange);
};
export const useDraftNews = () => useSyncExternalStore(onNews, () => news);

// Calls onChange when this device's draft was changed or ended by what another one did
export const onDraftReplaced = (onChange) => {
  window.addEventListener('draft-replaced', onChange);
  return () => window.removeEventListener('draft-replaced', onChange);
};
const replaced = (patch) => {
  tell(patch);
  window.dispatchEvent(new Event('draft-replaced'));
};

let session = null; // the token of whoever is logged in; null = offline mode, or nobody
let busy = false;
let again = false; // asked for while one was running
let fetchNext = false; // the next run fetches first, instead of only sending
let sendTimer;
let fetchTimer;
let unanswered = false; // a question was closed: nothing is sent until they come back and are asked again
const SEND_MS = 2000;

async function send(token, userId, keepalive) {
  const body = draftText(userId);
  if (!body) return;
  const id = JSON.parse(body).clientId;
  const synced = syncedFor(userId, id);
  if (alike(synced?.body, body)) return;
  const draft = { clientId: id, version: synced?.version ?? 0, body };
  const { version } = await putDraft(token, draft, keepalive);
  // Finished or discarded while it was on its way
  if (loadDraft(userId)?.clientId === id)
    write(syncedKey(userId), { id, version, body, from: synced?.from });
}

// This device goes on with `draft`, made from the server's `found`
function take(userId, draft, found, from, patch) {
  saveDraft(userId, draft);
  write(syncedKey(userId), { id: found.clientId, version: found.version, body: found.body, from });
  replaced(patch);
}

function end(userId, note) {
  cancelRestEnd();
  clearDraft(userId);
  replaced({ note, ask: null });
}

async function fetchAndSettle(token) {
  const userId = userIdOf(token);
  const had = loadDraft(userId)?.clientId ?? '';
  let found = await getDraft(token, had);

  // Finished on this device and not uploaded yet: that first. If the server refused it the member still
  // has it here, to open and fix, so it's not in progress any more
  const waiting = found.draft && isWaiting(token, found.draft.clientId);
  if (waiting) {
    await flush(token);
    found = await getDraft(token, had);
    const still = found.draft && isWaiting(token, found.draft.clientId);
    if (still && still !== 'refused') return;
    if (still) {
      await deleteDraft(token, found.draft.clientId);
      found.draft = null;
    }
  }
  const gone = read(goneKey(userId)) ?? [];
  if (found.draft && gone.includes(found.draft.clientId)) {
    await deleteDraft(token, found.draft.clientId);
    found.draft = null;
  }
  // Logged out meanwhile, or another workout started here: ask afresh
  if (!session || userIdOf(session) !== userId) return;
  const mine = loadDraft(userId);
  if ((mine?.clientId ?? '') !== had) {
    again = true;
    fetchNext = true;
    return;
  }
  if (gone.length) localStorage.removeItem(goneKey(userId));

  const theirs = found.draft && parseDraft(found.draft.body);
  const synced = mine && syncedFor(userId, mine.clientId);
  const base = synced && parseDraft(synced.body);
  const what = decide(mine, base, { ...found, theirs });
  if (what !== 'late' && what !== 'two' && news.ask) tell({ ask: null });

  if (what === 'take') take(userId, theirs, found.draft, true, {});
  if (what === 'two') tell({ ask: { kind: 'two', mine, theirs, found: found.draft } });
  if (what === 'late') {
    const sets = newTicks(mine, base);
    tell({ ask: { kind: 'late', name: mine.name, finished: found.finished, sets: sets.length } });
  }
  if (what === 'end') {
    const name = mine.name || t('draftSync.yourWorkout');
    end(
      userId,
      found.finished
        ? t('draftSync.wasFinishedOnAnotherDevice', { name })
        : t('draftSync.wasDiscardedOnAnotherDevice', { name }),
    );
    if (theirs) take(userId, theirs, found.draft, true, {});
  }
  if (what === 'replace') await deleteDraft(token, theirs.clientId);
  if (what === 'same' && synced?.version !== found.draft.version) {
    const untouched = alike(synced?.body, draftText(userId));
    const next = untouched ? theirs : merge(mine, theirs, base);
    const more = ticked(next).length - ticked(mine).length;
    const toast =
      more > 0
        ? { text: t('draftSync.addedFromAnotherDevice', { n: more }), at: Date.now() }
        : null;
    take(userId, next, found.draft, synced?.from, { toast });
  }
  // The server doesn't have it (never did, or lost it): it goes as a new one
  if (what === 'send' || what === 'replace') localStorage.removeItem(syncedKey(userId));
  if (what === 'send' || what === 'replace' || what === 'same') await send(token, userId);
}

// One at a time: a save and a fetch at once would each work from what the other is changing
async function run(keepalive) {
  if (!session) return;
  if (busy) {
    again = true;
    return;
  }
  busy = true;
  try {
    do {
      again = false;
      const fetching = fetchNext;
      fetchNext = false;
      if (fetching) await fetchAndSettle(session);
      // With a question open, what to send depends on the answer
      else if (!news.ask && !unanswered)
        await send(session, userIdOf(session), keepalive).catch((err) => {
          // Another device got in first: see what it did
          if (err.status !== 409) throw err;
          again = true;
          fetchNext = true;
        });
    } while (again && session);
  } catch {
    // No signal, or an API from before this: tried again at the next change, or on coming back
  } finally {
    busy = false;
    if (!news.checked) tell({ checked: true });
  }
}

export function syncDraft() {
  fetchNext = true;
  unanswered = false;
  return run();
}

// The draft changed on this device: sent once the member pauses, or puts the phone down. `kept`: it's
// saved on this phone
export function draftChanged(kept) {
  if (news.note) tell({ note: '' });
  if (news.phoneFull === kept) tell({ phoneFull: !kept });
  clearTimeout(sendTimer);
  sendTimer = setTimeout(() => {
    sendTimer = null;
    run();
  }, SEND_MS);
}

// Thrown away here, so it mustn't come back from the server
export function discardDraft(userId) {
  const id = loadDraft(userId)?.clientId;
  clearDraft(userId);
  if (id) write(goneKey(userId), [...(read(goneKey(userId)) ?? []), id]);
  syncDraft();
}

// Nothing of it left on this device, for a deleted account
export function forgetDraft(userId) {
  clearDraft(userId);
  localStorage.removeItem(goneKey(userId));
}

// Runs while someone is logged in; returns the function that stops it
export function startDraftSync(token) {
  const sameMember = session && userIdOf(session) === userIdOf(token);
  session = token;
  if (!sameMember) news = { ...QUIET, checked: false };
  tell({});
  // Coming back can be both of these at once, and changing page as well
  const fetchSoon = () => {
    clearTimeout(fetchTimer);
    fetchTimer = setTimeout(syncDraft, 50);
  };
  const onVisible = () => {
    if (document.visibilityState === 'visible') return fetchSoon();
    // Put down: a phone stops the page's timers, so a change still waiting goes now
    if (!sendTimer) return;
    clearTimeout(sendTimer);
    sendTimer = null;
    run(true);
  };
  document.addEventListener('visibilitychange', onVisible);
  window.addEventListener('focus', fetchSoon);
  window.addEventListener('online', fetchSoon);
  const stopOutbox = onOutboxChange(fetchSoon);
  syncDraft();
  return () => {
    document.removeEventListener('visibilitychange', onVisible);
    window.removeEventListener('focus', fetchSoon);
    window.removeEventListener('online', fetchSoon);
    stopOutbox();
    clearTimeout(fetchTimer);
  };
}

export function stopDraftSync() {
  session = null;
  news = QUIET;
  clearTimeout(sendTimer);
  clearTimeout(fetchTimer);
}

// The member left the dashboard, so they've had the chance to read it
export const noteRead = () => news.note && tell({ note: '' });

const saveToHistory = (draft) =>
  queue(session, { clientId: draft.clientId, ...toWorkout(draft, draft.unit) }, draft);

// Two workouts in progress: goes on with one, and the other is saved with the sets ticked in it
export function pickDraft(theirs) {
  const { ask } = news;
  const userId = userIdOf(session);
  // As it is now, with anything typed since the question came up
  const mine = loadDraft(userId) ?? ask.mine;
  const other = theirs ? mine : ask.theirs;
  saveToHistory(other);
  const patch = {
    ask: null,
    toast: {
      text: t('draftSync.isInHistory', { name: other.name || t('draftSync.workout') }),
      at: Date.now(),
    },
  };
  if (theirs) {
    cancelRestEnd();
    take(userId, ask.theirs, ask.found, true, patch);
  } else tell(patch);
  flush(session).then(syncDraft);
}

// It ended on another device, with sets ticked here that weren't in it
export function settleLate(keep) {
  const userId = userIdOf(session);
  const mine = loadDraft(userId);
  const synced = syncedFor(userId, mine.clientId);
  const fresh = newTicks(mine, synced && parseDraft(synced.body));
  if (keep)
    saveToHistory({
      ...mine,
      clientId: crypto.randomUUID(),
      exercises: mine.exercises.map((e) => ({
        ...e,
        sets: e.sets.filter((s) => fresh.includes(s)),
      })),
    });
  end(userId, keep ? t('draftSync.savedToHistory', { n: fresh.length }) : '');
  flush(session).then(syncDraft);
}

// Closed without an answer: asked again next time they come back to the app
export function askLater() {
  unanswered = true;
  tell({ ask: null });
}
