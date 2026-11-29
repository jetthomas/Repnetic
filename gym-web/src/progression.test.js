import { test } from 'node:test';
import assert from 'node:assert/strict';
import { e1rm, isPr, stepKg, suggest } from './progression.js';

const set = (weightKg, reps, extra = {}) => ({ weightKg, reps, rir: null, type: null, ...extra });

test('every set hit its reps: one step up from the heaviest', () => {
  assert.deepEqual(suggest([set(80, 8), set(80, 8), set(80, 8)], null, 2.5), {
    kg: 82.5,
    up: true,
  });
});

test('a set short of the reps, or all-out, stays at the same weight', () => {
  assert.deepEqual(suggest([set(80, 8), set(80, 6)], null, 2.5), { kg: 80, up: false });
  assert.deepEqual(suggest([set(80, 8, { rir: 0 })], null, 2.5), { kg: 80, up: false });
  assert.deepEqual(suggest([set(80, 8, { type: 'failure' })], null, 2.5), { kg: 80, up: false });
});

test("a routine's target reps decide, and warm-ups don't count", () => {
  const sets = [set(40, 10, { type: 'warmup' }), set(80, 8), set(80, 8)];
  assert.deepEqual(suggest(sets, 10, 2.5), { kg: 80, up: false }, 'short of the 10 aimed for');
  assert.deepEqual(suggest(sets, 8, 2.5), { kg: 82.5, up: true });
});

test('nothing to go on, or no weight to add: no suggestion', () => {
  assert.equal(suggest([], null, 2.5), null);
  assert.equal(suggest([set(40, 10, { type: 'warmup' })], null, 2.5), null);
  assert.equal(suggest([set(0, 12)], null, stepKg('body only', 'kg')), null);
});

test('steps: 2 kg dumbbells, 2.5 kg otherwise, 5 lb in lb', () => {
  assert.equal(stepKg('dumbbell', 'kg'), 2);
  assert.equal(stepKg('barbell', 'kg'), 2.5);
  assert.equal(Math.round(stepKg('barbell', 'lb') * 1000) / 1000, 2.268);
});

test('one-rep max estimate', () => {
  assert.equal(e1rm(100, 5), 100 * (1 + 5 / 30));
  assert.ok(e1rm(100, 5) > e1rm(100, 4), 'one more rep at the same weight is a PR');
});

const lift = (kg, reps) => ({ kg, reps });

test('a loaded set is a PR when its one-rep max beats the best before and this workout', () => {
  assert.equal(isPr(lift(100, 6), [], 110, null), true, '116.7 beats 110');
  assert.equal(isPr(lift(100, 5), [lift(100, 6)], 110, null), false, 'a better set already today');
  assert.equal(isPr(lift(100, 6), [], null, null), false, 'first time: nothing to beat');
});

// A pull-up's one-rep max is 0 kg × anything = 0, so it could never beat anything on that
test('a set with no weight is a PR on its reps', () => {
  assert.equal(isPr(lift(0, 13), [], 0, 12), true, 'one rep more than ever');
  assert.equal(isPr(lift(0, 12), [], 0, 12), false, 'matching the best is no PR');
  assert.equal(isPr(lift(0, 13), [lift(0, 14)], 0, 12), false, 'more already today');
  assert.equal(isPr(lift(0, 13), [lift(10, 15)], 0, 12), true, 'a weighted set is another measure');
  assert.equal(isPr(lift(0, 20), [], 50, null), false, 'never done at 0 kg: nothing to beat');
});
