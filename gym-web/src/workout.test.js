import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  filled,
  newSet,
  openAfter,
  pair,
  suggestionFor,
  target,
  toWorkout,
  withNewSet,
  withSet,
  withSetAt,
  withUnilateral,
  withWarmups,
  withoutSet,
} from './workout.js';

const set = (o = {}) => ({ weight: '', reps: '', rir: '', done: false, ...o });
const exercise = (o = {}) => ({
  id: 1,
  name: 'Bench press',
  equipment: 'barbell',
  previous: [],
  sets: [set()],
  ...o,
});
const START = Date.UTC(2026, 10, 30, 9, 0);
const draft = (exercises, o = {}) => ({
  name: ' Push day ',
  notes: '',
  startedAt: START,
  exercises,
  ...o,
});
const ticked = (weight, reps, o = {}) => set({ weight, reps, done: true, ...o });

test('a unilateral row becomes a left and a right row, keeping the rest of it', () => {
  assert.deepEqual(pair({ reps: '8', type: 'warmup' }), [
    { reps: '8', type: 'warmup', side: 'L' },
    { reps: '8', type: 'warmup', side: 'R' },
  ]);
});

test('Plus suggests a weight from last time, but not for a past workout or a free member', () => {
  const e = exercise({ next: { topKg: 60, up: true } });
  assert.deepEqual(suggestionFor(e, { plus: true, past: false, unit: 'kg' }), {
    kg: 62.5,
    up: true,
  });
  assert.equal(suggestionFor(e, { plus: true, past: true, unit: 'kg' }), null);
  assert.equal(suggestionFor(e, { plus: false, past: false, unit: 'kg' }), null);
});

test('a working set aims for the suggestion, else the routine; a warm-up aims for nothing', () => {
  const e = exercise({ targetKg: 50, targetRir: 2 });
  assert.deepEqual(target(e, set(), { kg: 62.5 }), { kg: 62.5, rir: 2 });
  assert.deepEqual(target(e, set(), null), { kg: 50, rir: 2 });
  assert.deepEqual(target(e, set({ type: 'warmup' }), { kg: 62.5 }), {});
});

test('ticking logs what was typed, else the target, else last time', () => {
  const e = exercise({
    previous: [{ weightKg: 60, reps: 8 }],
    sets: [set({ weight: '70', reps: '5' }), set()],
    targetReps: 10,
  });
  const opts = { unit: 'kg', showRir: false, suggestion: null };
  assert.deepEqual(filled(e, 0, opts), { weight: '70', reps: '5', rir: '' });
  // Nothing typed and no target: last time's weight (its exact kg kept), and its reps
  assert.deepEqual(filled({ ...e, sets: [set()] }, 0, opts), {
    weight: '60',
    kg: 60,
    reps: '8',
    rir: '',
  });
  // No last time for row 2: the routine's reps
  assert.equal(filled(e, 1, opts).reps, '10');
  // Today's target beats last time's weight
  assert.equal(
    filled({ ...e, sets: [set()] }, 0, { ...opts, suggestion: { kg: 62.5 } }).weight,
    '62.5',
  );
});

test("the routine's RIR is only filled in while RIR is shown", () => {
  const e = exercise({ sets: [set({ weight: '60', reps: '8' })], targetRir: 2 });
  assert.equal(filled(e, 0, { unit: 'kg', showRir: true, suggestion: null }).rir, '2');
  assert.equal(filled(e, 0, { unit: 'kg', showRir: false, suggestion: null }).rir, '');
});

test('only ticked sets are sent, and exercises with none ticked are left out', () => {
  const w = toWorkout(
    draft([
      exercise({ sets: [ticked('60', '8', { doneAt: START + 60_000 }), set({ weight: '60' })] }),
      exercise({ id: 2, sets: [set({ weight: '20', reps: '10' })] }),
    ]),
    'kg',
  );
  assert.equal(w.name, 'Push day');
  assert.equal(w.date, '2026-11-30T09:00:00.000Z');
  assert.deepEqual(w.exercises, [
    {
      exerciseId: 1,
      notes: '',
      supersetWithNext: false,
      sets: [{ weightKg: 60, reps: 8, rir: null, side: null, type: null, bodyWeightKg: null }],
    },
  ]);
  assert.equal(w.durationSec, 60, 'up to the last ticked set');
});

test("an exercise's note is sent trimmed", () => {
  const w = toWorkout(
    draft([exercise({ notes: '  seat on 4\n', sets: [ticked('60', '8')] })]),
    'kg',
  );
  assert.equal(w.exercises[0].notes, 'seat on 4');
});

test('a superset is worked out after dropping exercises with nothing ticked', () => {
  // A, B and C linked; B has nothing ticked, so A and C stay a superset
  const w = toWorkout(
    draft([
      exercise({ id: 1, withNext: true, sets: [ticked('60', '8')] }),
      exercise({ id: 2, withNext: true }),
      exercise({ id: 3, sets: [ticked('20', '12')] }),
    ]),
    'kg',
    START + 1000,
  );
  assert.deepEqual(
    w.exercises.map((e) => [e.exerciseId, e.supersetWithNext]),
    [
      [1, true],
      [3, false],
    ],
  );
});

test('a weight shown in lb is sent in kg, and RIR, side and type go along', () => {
  const w = toWorkout(
    draft([exercise({ sets: [ticked('135', '5', { rir: '2', side: 'L', type: 'drop' })] })]),
    'lb',
    START + 1000,
  );
  assert.deepEqual(w.exercises[0].sets[0], {
    weightKg: 61.235,
    reps: 5,
    rir: 2,
    side: 'L',
    type: 'drop',
    bodyWeightKg: null,
  });
});

test("a bodyweight exercise's sets carry the workout's body weight; others don't", () => {
  const pullUp = exercise({ id: 3, equipment: 'body only', sets: [ticked('20', '6')] });
  const bench = exercise({ sets: [ticked('60', '8')] });
  const sent = (o) =>
    toWorkout(draft([pullUp, bench], o), 'kg', START).exercises.map((e) => [
      e.sets[0].weightKg,
      e.sets[0].bodyWeightKg,
    ]);
  assert.deepEqual(sent({ bodyKg: 80 }), [
    [20, 80],
    [60, null],
  ]);
  assert.deepEqual(
    sent({}),
    [
      [20, null],
      [60, null],
    ],
    'no body weight known',
  );
});

test('a bodyweight set with nothing typed and no last time logs 0 added', () => {
  const pullUp = exercise({ equipment: 'body only', sets: [set({ reps: '8' })] });
  assert.equal(filled(pullUp, 0, { unit: 'kg', showRir: false, suggestion: null }).weight, '0');
  assert.equal(
    filled(exercise(), 0, { unit: 'kg', showRir: false, suggestion: null }).weight,
    '',
    'a loaded exercise still needs a weight',
  );
});

test('how long it took: the minutes given for a past workout, capped at a day', () => {
  const one = [exercise({ sets: [ticked('60', '8')] })];
  assert.equal(toWorkout(draft(one, { past: true, minutes: '45' }), 'kg').durationSec, 2700);
  assert.equal(toWorkout(draft(one, { past: true, minutes: '' }), 'kg').durationSec, null);
  assert.equal(toWorkout(draft(one, { past: true, minutes: '2000' }), 'kg').durationSec, 86400);
  // Nothing ticked: no length, rather than a nonsense one
  assert.equal(toWorkout(draft([exercise()]), 'kg').durationSec, null);
  assert.equal(toWorkout(draft(one, { name: '  ' }), 'kg', START).name, 'Workout');
});

test('changing one set leaves the others alone', () => {
  const e = exercise({ sets: [set({ reps: '5' }), set({ reps: '6' })] });
  assert.deepEqual(
    withSet(e, 1, { reps: '8', done: true }).sets.map((s) => [s.reps, s.done]),
    [
      ['5', false],
      ['8', true],
    ],
  );
  assert.equal(e.sets[1].reps, '6', 'the draft itself is not changed');
});

test('Add set adds one row, or a left and a right row for a unilateral exercise', () => {
  assert.deepEqual(withNewSet(exercise()).sets, [newSet(), newSet()]);
  const sides = withNewSet(exercise({ unilateral: true, sets: [] })).sets.map((s) => s.side);
  assert.deepEqual(sides, ['L', 'R']);
});

test("removing a set takes last time's set in that row with it", () => {
  const e = exercise({
    sets: [set({ reps: '1' }), set({ reps: '2' }), set({ reps: '3' })],
    previous: [{ reps: 10 }, { reps: 20 }, { reps: 30 }],
  });
  const left = withoutSet(e, 1);
  assert.deepEqual(
    left.sets.map((s) => s.reps),
    ['1', '3'],
  );
  assert.deepEqual(
    left.previous.map((p) => p.reps),
    [10, 30],
  );
});

test('unilateral splits each row into left and right, and back again', () => {
  const e = exercise({
    sets: [set({ reps: '8', type: 'warmup' }), set({ reps: '6' })],
    previous: [{ reps: 8, weightKg: 10 }],
  });
  const split = withUnilateral(e, true);
  assert.equal(split.unilateral, true);
  assert.deepEqual(
    split.sets.map((s) => [s.side, s.reps, s.type]),
    [
      ['L', '8', 'warmup'],
      ['R', '8', 'warmup'],
      ['L', '6', undefined],
      ['R', '6', undefined],
    ],
  );
  assert.deepEqual(
    split.previous.map((p) => p.side),
    ['L', 'R'],
  );
  const back = withUnilateral(split, false);
  assert.deepEqual(
    back.sets.map((s) => [s.side, s.reps]),
    [
      [null, '8'],
      [null, '6'],
    ],
  );
  assert.equal(back.previous.length, 1);
});

test("warm-ups go before the first working set, in place of blank ones, and rows keep last time's set", () => {
  const e = exercise({
    sets: [set({ type: 'warmup' }), set({ weight: '100' })],
    previous: [
      { weightKg: 40, reps: 5, type: 'warmup' },
      { weightKg: 100, reps: 5 },
    ],
  });
  const w = withWarmups(e, [
    { weight: 20, reps: 10 },
    { weight: 40, reps: 5 },
  ]);
  assert.deepEqual(
    w.sets.map((s) => [s.type, s.weight, s.reps]),
    [
      ['warmup', '20', '10'],
      ['warmup', '40', '5'],
      [undefined, '100', ''],
    ],
  );
  assert.deepEqual(w.previous, [{}, {}, { weightKg: 100, reps: 5 }]);
});

test('on a unilateral exercise each warm-up is a pair, and Unilateral off keeps the rows in line', () => {
  const e = exercise({
    unilateral: true,
    sets: [set({ side: 'L', weight: '60' }), set({ side: 'R' })],
    previous: [
      { weightKg: 60, reps: 8, side: 'L' },
      { weightKg: 60, reps: 8, side: 'R' },
    ],
  });
  const w = withWarmups(e, [{ weight: 20, reps: 10 }]);
  assert.deepEqual(
    w.sets.map((s) => [s.side, s.type, s.weight]),
    [
      ['L', 'warmup', '20'],
      ['R', 'warmup', '20'],
      ['L', undefined, '60'],
      ['R', undefined, ''],
    ],
  );
  const back = withUnilateral(w, false);
  assert.deepEqual(
    back.sets.map((s) => s.type),
    ['warmup', undefined],
  );
  assert.deepEqual(back.previous, [{ side: null }, { weightKg: 60, reps: 8, side: null }]);
});

test('withSetAt puts back exactly what withoutSet took out, from any row', () => {
  const e = exercise({
    sets: [set({ reps: '1' }), set({ reps: '2' }), set({ reps: '3' })],
    previous: [{ reps: 10 }, { reps: 20 }],
  });
  for (const j of [0, 1, 2]) {
    assert.deepEqual(withSetAt(withoutSet(e, j), j, e.sets[j], e.previous.slice(j, j + 1)), e);
  }
});

test('openAfter goes round a superset, and otherwise leaves the exercise open', () => {
  const s = (done, o) => ({ done, ...o });
  const ex = (sets, withNext) => ({ sets, withNext });
  // On its own: stays, with a set left or not
  assert.equal(openAfter([ex([s(true), s(false)]), ex([s(false)])], 0, 0), 0);
  assert.equal(openAfter([ex([s(false)]), ex([s(true)]), ex([s(false)])], 1, 0), 1);
  assert.equal(openAfter([ex([s(true)])], 0, 0), 0, 'nothing left');
  // A + B, then C: A to B, B back to A, and past a partner that's finished
  const left = [s(true), s(false)];
  assert.equal(openAfter([ex(left, true), ex([s(false)]), ex([s(false)])], 0, 0), 1);
  assert.equal(openAfter([ex(left, true), ex(left), ex([s(false)])], 1, 0), 0);
  assert.equal(openAfter([ex(left, true), ex([s(true)]), ex([s(false)])], 0, 0), 0);
  assert.equal(openAfter([ex([s(true)], true), ex([s(true)]), ex([s(false)])], 1, 0), 1);
  // Straight on to the next row: after a warm-up, the left of a pair, and before a drop set
  for (const sets of [
    [s(true, { type: 'warmup' }), s(false)],
    [s(true, { side: 'L' }), s(false, { side: 'R' })],
    [s(true), s(false, { type: 'drop' })],
  ])
    assert.equal(openAfter([ex(sets, true), ex([s(false)])], 0, 0), 0);
});
