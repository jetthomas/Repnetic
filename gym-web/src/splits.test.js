import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DAYS, GOALS, splitFor } from './splits.js';

// The library as it's seeded (exercises.json), with ids, as the API lists it
const library = JSON.parse(
  readFileSync(new URL('../../exercises.json', import.meta.url), 'utf8'),
).map((e, i) => ({ id: i + 1, name: e.name, mine: false }));

test('every split finds all its exercises in the library, in at most 3 routines', () => {
  for (const [goal] of GOALS)
    for (const [days] of DAYS) {
      const split = splitFor(goal, days, library);
      assert.ok(split.length >= 2 && split.length <= 3, `${goal} ${days}`);
      for (const r of split) assert.ok(r.exercises.length >= 5, r.name);
    }
});

test('the goal sets the sets and reps: main lifts first, then the rest', () => {
  const push = (goal) => splitFor(goal, '5-6', library)[0];
  assert.equal(push('strength').name, 'Push day');
  const setsReps = (r) => r.exercises.map((e) => `${e.sets}x${e.reps}`);
  assert.deepEqual(setsReps(push('strength')), ['5x5', '5x5', '3x8', '3x8', '3x8']);
  assert.deepEqual(setsReps(push('muscle')), ['4x8', '4x8', '3x12', '3x12', '3x12']);
  assert.deepEqual(setsReps(push('fat')), ['3x10', '3x10', '3x12', '3x12', '3x12']);
});

test("a member's own exercise isn't used, and a missing one gives way to its first substitute", () => {
  const own = { id: 999, name: 'Barbell Squat', mine: true };
  const lacking = library.filter((e) => e.name !== 'Barbell Squat' && e.name !== 'Leg Press');
  const [, lower] = splitFor('muscle', '4', [...lacking, own]);
  assert.deepEqual(
    lower.exercises.map((e) => e.name),
    [
      'Front Barbell Squat',
      'Romanian Deadlift',
      'Hack Squat',
      'Lying Leg Curls',
      'Standing Calf Raises',
    ],
  );
  assert.equal(lower.exercises[0].sets, '4', 'still a main lift');
});

test('every exercise in the plans has substitutes in the library to swap to, itself first', () => {
  for (const [days] of DAYS)
    for (const r of splitFor('muscle', days, library))
      for (const e of r.exercises) {
        assert.ok(e.options.length >= 3, e.name);
        assert.equal(e.options[0].id, e.exerciseId, e.name);
      }
});
