import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DAYS, GOALS, splitFor, standInsFor } from './splits.js';

// Every split id, from the days they fit; Body parts fits two, so once each
const SPLITS = [...new Set(DAYS.flatMap(([, , splits]) => splits.map(([id]) => id)))];

// The library as it's seeded (exercises.json), with ids, as the API lists it
const library = JSON.parse(
  readFileSync(new URL('../../exercises.json', import.meta.url), 'utf8'),
).map((e, i) => ({ id: i + 1, name: e.name, equipment: e.equipment, mine: false }));

test('every split finds all its exercises in the library, in at most 3 routines', () => {
  for (const [goal] of GOALS)
    for (const id of SPLITS) {
      const split = splitFor(goal, id, library);
      assert.ok(split.length >= 2 && split.length <= 3, `${goal} ${id}`);
      for (const r of split) assert.ok(r.exercises.length >= 5, r.name);
    }
});

test('a bodyweight plan is all calisthenics, each move once a routine', () => {
  const kit = new Map(library.map((e) => [e.id, e.equipment]));
  for (const id of SPLITS)
    for (const r of splitFor('muscle', id, library, true)) {
      assert.ok(r.exercises.length >= 4, `${id} ${r.name}`);
      const ids = r.exercises.map((e) => e.exerciseId);
      assert.equal(new Set(ids).size, ids.length, `${r.name} repeats an exercise`);
      for (const e of r.exercises) {
        // Body only, a bar or rings ("other"), or none listed
        assert.ok([undefined, null, 'body only', 'other'].includes(kit.get(e.exerciseId)), e.name);
        assert.equal(e.options[0].id, e.exerciseId, e.name);
      }
    }
  const [pull] = splitFor('muscle', 'ppl', library, true).slice(1);
  assert.deepEqual(
    pull.exercises.map((e) => e.name),
    ['Inverted Row', 'Pullups', 'Bodyweight Mid Row', 'Scapular Pull-Up', 'Chin-Up'],
  );
});

test('3 days gets full body A, B and C; 2 days just A and B', () => {
  assert.deepEqual(
    splitFor('muscle', 'full-3', library).map((r) => r.name),
    ['Full body A', 'Full body B', 'Full body C'],
  );
  assert.deepEqual(
    splitFor('muscle', 'full-2', library).map((r) => r.name),
    ['Full body A', 'Full body B'],
  );
  assert.deepEqual(
    splitFor('muscle', 'parts', library).map((r) => r.name),
    ['Chest & triceps', 'Back & biceps', 'Legs & shoulders'],
  );
});

test('the goal sets the sets and reps: main lifts first, then the rest', () => {
  const push = (goal) => splitFor(goal, 'ppl', library)[0];
  assert.equal(push('strength').name, 'Push day');
  const setsReps = (r) => r.exercises.map((e) => `${e.sets}x${e.reps}`);
  assert.deepEqual(setsReps(push('strength')), ['5x5', '5x5', '3x8', '3x8', '3x8']);
  assert.deepEqual(setsReps(push('muscle')), ['4x8', '4x8', '3x12', '3x12', '3x12']);
  assert.deepEqual(setsReps(push('fat')), ['3x10', '3x10', '3x12', '3x12', '3x12']);
});

test("a member's own exercise isn't used, and a missing one gives way to its first substitute", () => {
  const own = { id: 999, name: 'Barbell Squat', mine: true };
  const lacking = library.filter((e) => e.name !== 'Barbell Squat' && e.name !== 'Leg Press');
  const [, lower] = splitFor('muscle', 'upper-lower', [...lacking, own]);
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
  for (const id of SPLITS)
    for (const r of splitFor('muscle', id, library))
      for (const e of r.exercises) {
        assert.ok(e.options.length >= 3, e.name);
        assert.equal(e.options[0].id, e.exerciseId, e.name);
      }
});

test('a taken machine has its substitutes to swap to, and a way back', () => {
  const names = (name, from) => {
    const e = library.find((x) => x.name === name) ?? { id: 0, name };
    return standInsFor({ ...e, from }, [{ id: 999, name: 'Pushups', mine: true }, ...library]).map(
      (x) => (x.id === 999 ? 'the own one' : x.name),
    );
  };
  const id = (name) => library.find((e) => e.name === name).id;
  const bench = 'Barbell Bench Press - Medium Grip';
  assert.deepEqual(names(bench), [
    'Dumbbell Bench Press',
    'Machine Bench Press',
    'Smith Machine Bench Press',
    'Pushups',
  ]);
  // Only ever a substitute: what it stands in for, and that one's others
  assert.deepEqual(names('Smith Machine Bench Press'), [
    bench,
    'Dumbbell Bench Press',
    'Machine Bench Press',
    'Pushups',
  ]);
  // Romanian Deadlift's own list has no Barbell Deadlift, so the way back comes from the swap
  assert.equal(names('Romanian Deadlift').includes('Barbell Deadlift'), false);
  assert.equal(names('Romanian Deadlift', id('Barbell Deadlift'))[0], 'Barbell Deadlift');
  // Already in the list: once
  const back = names('Dumbbell Bench Press', id(bench));
  assert.equal(back.filter((n) => n === bench).length, 1);
  assert.deepEqual(names('Landmine Press'), []);
  assert.ok(!names(bench).includes('the own one'));
});
