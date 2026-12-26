import { stepKg, suggest } from './progression.js';
import { supersetIds } from './supersets.js';
import { setKg, weightField } from './units.js';
import { t } from './text.js';

// The workout screen's working-out, kept apart from its markup so it can be tested on its own.
// `exercise` is one of a draft's exercises (Draft.jsx): its sets as typed, and last time's in `previous`

// A pull-up, a dip, a push-up: the member's body weight is the load, and the weight box is what's
// added on top (a belt, a vest), 0 when nothing is
export const isBodyweight = (equipment) => equipment === 'body only';

// An empty row. Its fields are strings while typing; `weight` is in the draft's unit
export const newSet = () => ({ weight: '', reps: '', rir: '', done: false });

// A unilateral exercise's row as a left and a right row
export const pair = (row) => [
  { ...row, side: 'L' },
  { ...row, side: 'R' },
];

// Set j with `patch` applied
export const withSet = (exercise, j, patch) => ({
  ...exercise,
  sets: exercise.sets.map((s, k) => (k === j ? { ...s, ...patch } : s)),
});

// One more row at the end: a left and a right one for a unilateral exercise
export const withNewSet = (exercise) => ({
  ...exercise,
  sets: [...exercise.sets, ...(exercise.unilateral ? pair(newSet()) : [newSet()])],
});

// Warm-up rows (warmups.js: [{ weight, reps }] in the member's unit) before the first working set,
// in place of any warm-up rows already there (a draft copies last time's, blank). Those rows' "previous"
// go with them, and each new row gets an empty one, so the working sets keep their own. Empty, not
// null: withUnilateral pairs and filters them by side
export function withWarmups(exercise, sets) {
  const first = exercise.sets.findIndex((s) => s.type !== 'warmup');
  const rows = sets.flatMap(({ weight, reps }) => {
    const row = { ...newSet(), type: 'warmup', weight: String(weight), reps: String(reps) };
    return exercise.unilateral ? pair(row) : [row];
  });
  return {
    ...exercise,
    sets: [...rows, ...exercise.sets.slice(first)],
    previous: [
      ...rows.map((r) => (r.side ? { side: r.side } : {})),
      ...exercise.previous.slice(first),
    ],
  };
}

// The exercise to have open once set j of exercise i is ticked: round its superset, one set of each at
// a time. Otherwise i stays open, even with its last set ticked, so + Add set adds to the one being
// done. A warm-up, the left of a pair and a set with a drop set after it lead on to the next row
export function openAfter(exercises, i, j) {
  const left = (k) => exercises[k].sets.some((s) => !s.done);
  const { sets } = exercises[i];
  const next = sets[j + 1];
  if (
    next &&
    !next.done &&
    (sets[j].type === 'warmup' || next.side === 'R' || next.type === 'drop')
  )
    return i;
  const ids = supersetIds(exercises);
  // From the one after i, round to i itself
  const round = exercises.map((_, k) => (i + 1 + k) % exercises.length);
  return round.find((k) => ids[k] === ids[i] && left(k)) ?? i;
}

// Set j taken out. Last time's set goes too, so the rows below keep their own "previous"
export const withoutSet = (exercise, j) => ({
  ...exercise,
  sets: exercise.sets.filter((_, k) => k !== j),
  previous: exercise.previous.filter((_, k) => k !== j),
});

// Undoes withoutSet: set j back in its place, with what withoutSet took from `previous` (none or one)
export const withSetAt = (exercise, j, set, previous) => ({
  ...exercise,
  sets: [...exercise.sets.slice(0, j), set, ...exercise.sets.slice(j)],
  previous: [...exercise.previous.slice(0, j), ...previous, ...exercise.previous.slice(j)],
});

// Each row becomes a left and a right row, or each pair goes back to one row. The card locks this
// once a set is ticked, so nothing logged is lost
export function withUnilateral(exercise, on) {
  const single = (rows) => rows.filter((r) => r.side !== 'R').map((r) => ({ ...r, side: null }));
  return {
    ...exercise,
    unilateral: on,
    sets: on ? exercise.sets.flatMap(pair) : single(exercise.sets),
    previous: on ? exercise.previous.flatMap(pair) : single(exercise.previous),
  };
}

// Plus: today's weight from the API's word on last time's sets (`next`, progression.js). None while
// typing in a past workout
export const suggestionFor = (exercise, { plus, past, unit }) =>
  plus && !past ? suggest(exercise.next, stepKg(exercise.equipment, unit)) : null;

// What a working set aims for today: the weight Plus suggests, else the routine's; the routine's RIR
export const target = (exercise, set, suggestion) =>
  set.type === 'warmup' ? {} : { kg: suggestion?.kg ?? exercise.targetKg, rir: exercise.targetRir };

// What ticking set j would log: what was typed, else today's target weight, else last time's
// numbers, else nothing added for a bodyweight exercise; reps fall back to last time's, then the
// routine's target; RIR to the routine's, only while RIR is shown. A weight from the server keeps
// its exact kg, so it's logged unchanged whatever unit shows it
export function filled(exercise, j, { unit, showRir, suggestion }) {
  const set = exercise.sets[j];
  const prev = exercise.previous[j];
  const goal = target(exercise, set, suggestion);
  const kg = goal.kg ?? prev?.weightKg ?? (isBodyweight(exercise.equipment) ? 0 : null);
  const weight = set.weight !== '' ? { weight: set.weight } : weightField(kg, unit);
  const reps = set.reps !== '' ? set.reps : String(prev?.reps ?? exercise.targetReps ?? '');
  const rir = set.rir !== '' || !showRir ? set.rir : String(goal.rir ?? '');
  return { ...weight, reps, rir };
}

// The workout as the API takes it: only ticked sets, and only exercises with one ticked. `now` is
// for sets ticked before doneAt was kept, which count as just now
export function toWorkout(draft, unit, now = Date.now()) {
  const ids = supersetIds(draft.exercises);
  const exercises = draft.exercises
    .map((e, i) => ({
      superset: ids[i],
      exerciseId: e.id,
      notes: (e.notes ?? '').trim(),
      sets: e.sets
        .filter((s) => s.done)
        .map((s) => ({
          weightKg: setKg(s, unit),
          reps: Number(s.reps),
          rir: s.rir === '' ? null : Number(s.rir),
          side: s.side ?? null,
          type: s.type ?? null,
          // The workout's body weight (draft.bodyKg), on a bodyweight exercise only; null if unknown
          bodyWeightKg: isBodyweight(e.equipment) ? (draft.bodyKg ?? null) : null,
        })),
    }))
    .filter((e) => e.sets.length > 0)
    // Worked out after dropping exercises with nothing ticked, which may have been in a superset
    .map(({ superset, ...e }, k, kept) => ({
      ...e,
      supersetWithNext: kept[k + 1]?.superset === superset,
    }));
  const lastTick = Math.max(
    ...draft.exercises.flatMap((e) => e.sets.filter((s) => s.done).map((s) => s.doneAt ?? now)),
  );
  // Typed in afterwards: the minutes given, or unknown when blank. Live: up to the last ticked set
  const seconds = draft.past
    ? Number(draft.minutes) * 60
    : Math.round((lastTick - draft.startedAt) / 1000);
  return {
    name: draft.name.trim() || t('workout.workout'),
    date: new Date(draft.startedAt).toISOString(),
    // Always sent, '' when blank: on an edit that clears them, where leaving it out would keep them
    notes: draft.notes.trim(),
    // Unknown (null) when blank or nothing is ticked; the API allows up to a day
    durationSec: seconds > 0 ? Math.min(86400, seconds) : null,
    exercises,
  };
}
