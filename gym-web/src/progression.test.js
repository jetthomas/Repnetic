import { test } from 'node:test';
import assert from 'node:assert/strict';
import { e1rm, isPr, stepKg, suggest } from './progression.js';

// Whether to go up is the API's call (workouts.rs, next_lift, tested there); this adds the step
test('up: one step on from the heaviest; otherwise the same weight', () => {
  assert.deepEqual(suggest({ topKg: 80, up: true }, 2.5), { kg: 82.5, up: true });
  assert.deepEqual(suggest({ topKg: 80, up: false }, 2.5), { kg: 80, up: false });
  assert.deepEqual(suggest({ topKg: 60, up: true }, stepKg('barbell', 'lb')), {
    kg: 62.268,
    up: true,
  });
});

test('no word from the API (a free member, never done), or no weight to add: no suggestion', () => {
  assert.equal(suggest(null, 2.5), null);
  assert.equal(suggest(undefined, 2.5), null, 'a draft from before `next`');
  assert.equal(suggest({ topKg: 0, up: true }, stepKg('body only', 'kg')), null);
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
  // Its first set with a body weight saved: 12 reps came before, but no one-rep max did
  assert.equal(isPr(lift(80, 5), [], 0, 12), false, 'the first with a weight: nothing to beat');
});
