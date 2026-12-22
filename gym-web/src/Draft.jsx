import { getBest, getLastSets } from './api';
import { weightField, weightUnit } from './units';
import { newSet } from './workout';

// The workout in progress, kept in the browser so a refresh or a dead battery doesn't lose it.
// One per member, so on a shared phone nobody else sees it or saves it as theirs
const keyFor = (userId) => `workout-draft-${userId}`;

// As stored, for another device or to compare (draftSync.js); null = no workout in progress
export const draftText = (userId) => localStorage.getItem(keyFor(userId));

export const loadDraft = (userId) => parseDraft(draftText(userId));

// null when there's none, or it can't be read
export function parseDraft(text) {
  try {
    const draft = JSON.parse(text);
    // A draft saved before lb existed: kg, in a field called weightKg. Before notes: none. Before
    // each exercise had its own id (`added`): one now
    return (
      draft && {
        unit: 'kg',
        notes: '',
        ...draft,
        exercises: draft.exercises.map((e) => ({
          ...e,
          added: e.added ?? crypto.randomUUID(),
          sets: e.sets.map(({ weightKg, ...s }) => ({ weight: weightKg ?? '', ...s })),
        })),
      }
    );
  } catch {
    return null;
  }
}

export const saveDraft = (userId, draft) =>
  localStorage.setItem(keyFor(userId), JSON.stringify(draft));

export function clearDraft(userId) {
  localStorage.removeItem(keyFor(userId));
  localStorage.removeItem(`draft-synced-${userId}`); // draftSync.js
}

// "Tuesday workout" for a workout started on a Tuesday, so History isn't a list of identical
// names; the member can rename it
export const workoutName = (ms) =>
  `${new Date(ms).toLocaleDateString(undefined, { weekday: 'long' })} workout`;

export const newDraft = () => ({
  // Sent with the save, so the server stores it once even if the request is repeated
  clientId: crypto.randomUUID(),
  name: workoutName(Date.now()),
  startedAt: Date.now(),
  // Weights are typed in this unit for the whole workout, even if Settings changes halfway
  unit: weightUnit(),
  notes: '',
  exercises: [],
});

// A workout done earlier and typed in afterwards: a date and a length instead of a running clock
export function newPastDraft() {
  const startedAt = Date.now() - 60 * 60 * 1000;
  return { ...newDraft(), past: true, startedAt, name: workoutName(startedAt), minutes: '60' };
}

// A saved workout opened for editing: every set already ticked, in the member's unit.
// Kept out of localStorage (editingId), so it never replaces a workout in progress
export const editDraft = (workout, unit) => ({
  editingId: workout.id,
  past: true,
  name: workout.name,
  startedAt: new Date(workout.date).getTime(),
  minutes: workout.durationSec ? String(Math.round(workout.durationSec / 60)) : '',
  unit,
  notes: workout.notes ?? '',
  // The body weight its bodyweight sets were saved with, kept as it was then
  bodyKg:
    workout.exercises.flatMap((e) => e.sets).find((s) => s.bodyWeightKg != null)?.bodyWeightKg ??
    null,
  exercises: workout.exercises.map((e) => ({
    added: crypto.randomUUID(), // this one's own id: the same exercise can be in twice
    id: e.exerciseId,
    name: e.name,
    equipment: e.equipment,
    previous: [],
    unilateral: e.sets.some((s) => s.side),
    withNext: e.supersetWithNext,
    notes: e.notes ?? '',
    sets: e.sets.map((s) => ({
      ...weightField(s.weightKg, unit), // saved back unchanged unless the weight is edited
      reps: String(s.reps),
      rir: s.rir == null ? '' : String(s.rir),
      side: s.side,
      type: s.type,
      done: true,
    })),
  })),
});

// What an exercise added to a workout needs from the server: last time's sets (the grey
// "previous" column) and the bests so far, for PRs: `best` the estimated one-rep max, `bestReps`
// the most reps with no weight (an API before that field sends none: null). For Plus, `next`: the
// API's word on going up from last time against `targetReps` (getBest). No signal = none of them
export async function lastAndBest(token, exerciseId, targetReps) {
  const bests = await getBest(token, exerciseId, targetReps).catch(() => null);
  if (!bests) return { previous: [], best: null, bestReps: null, next: null };
  // shortcut: an API from before /best sent last time's sets needs /last too; drop once it's live
  const previous = bests.previous ?? (await getLastSets(token, exerciseId).catch(() => []));
  return {
    previous,
    best: bests.e1rmKg ?? null,
    bestReps: bests.bodyweightReps ?? null,
    next: bests.next ?? null,
  };
}

// A new workout laid out from a plan: a routine, or a past workout to do again.
// plan: [{ id, name, equipment, reps, weightKg, rir (each to aim for, or null), sets: [{ type, side }],
//   withNext (in a superset with the next one) }]
export async function plannedDraft(token, name, plan) {
  const exercises = await Promise.all(
    plan.map(async (p) => ({
      added: crypto.randomUUID(), // this one's own id: the same exercise can be in twice
      id: p.id,
      name: p.name,
      equipment: p.equipment,
      targetReps: p.reps ?? null,
      targetKg: p.weightKg ?? null,
      targetRir: p.rir ?? null,
      unilateral: p.sets.some((s) => s.side),
      withNext: !!p.withNext,
      ...(await lastAndBest(token, p.id, p.reps)),
      sets: p.sets.map((s) => ({ ...newSet(), type: s.type, side: s.side })),
    })),
  );
  return { ...newDraft(), name, exercises };
}

// A routine as plannedDraft's plan: its sets each a plain one, aiming for the routine's targets
export const routinePlan = (routine) =>
  routine.exercises.map((e) => ({
    id: e.exerciseId,
    name: e.name,
    equipment: e.equipment,
    reps: e.reps,
    weightKg: e.weightKg,
    rir: e.rir,
    sets: Array.from({ length: e.sets }, () => ({})),
    withNext: e.supersetWithNext,
  }));

// Fields are strings while typing; '' = not filled in yet. `weight` is in the draft's unit

// A time as a datetime-local box shows it, "2026-11-28T18:30", in the phone's own time zone
export function toLocalInput(ms) {
  const d = new Date(ms);
  d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
  return d.toISOString().slice(0, 16);
}

// "Show RIR on sets" on the Account screen; off until the member turns it on
export const rirShown = () => localStorage.getItem('show-rir') === '1';
export const saveRirShown = (on) => localStorage.setItem('show-rir', on ? '1' : '0');

// The rest timer's length in seconds, set on the Account screen; 90 until the member picks another
export const restSeconds = () => Number(localStorage.getItem('rest-seconds')) || 90;
export const saveRestSeconds = (seconds) => localStorage.setItem('rest-seconds', seconds);

// An exercise's own rest, picked on its card in a workout (a heavy squat and a curl rarely want the
// same). Kept on this device, like the default. 0 = none picked, so the default applies
const restKey = (exerciseId) => `rest-seconds-${exerciseId}`;
export const ownRest = (exerciseId) => Number(localStorage.getItem(restKey(exerciseId))) || 0;
export const setOwnRest = (exerciseId, seconds) =>
  seconds
    ? localStorage.setItem(restKey(exerciseId), seconds)
    : localStorage.removeItem(restKey(exerciseId));

// 754000 -> "12:34"
export function clock(ms) {
  const s = Math.max(0, Math.round(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}
