import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CLASSICS, suggestFor } from './routineSuggestions.js';

// The real library, as the API sends it: the free-exercise-db file the database is seeded from
const library = JSON.parse(readFileSync(new URL('../../exercises.json', import.meta.url))).map(
  (e, i) => ({
    id: i + 1,
    name: e.name,
    equipment: e.equipment,
    primaryMuscles: e.primaryMuscles,
    secondaryMuscles: e.secondaryMuscles,
    mine: false,
  }),
);
const id = (name) => {
  const e = library.find((x) => x.name === name);
  assert.ok(e, `${name} is in the library`);
  return e.id;
};
const suggested = (names, lib = library) => {
  const { day, suggestions } = suggestFor(names.map(id), lib);
  return { day, list: suggestions.map((s) => `${s.why}: ${s.exercise.name}`) };
};

test('every classic exercise is in the library, by its exact name', () => {
  for (const name of CLASSICS) id(name);
});

test('a bench press makes a push day: upper chest, shoulders and triceps come next', () => {
  assert.deepEqual(suggested(['Barbell Bench Press - Medium Grip']), {
    day: 'push',
    list: [
      'Upper chest: Barbell Incline Bench Press - Medium Grip',
      'Shoulder press: Dumbbell Shoulder Press',
      'Triceps: Triceps Pushdown',
      'Side delts: Side Lateral Raise',
    ],
  });
});

test('parts already in the routine are not suggested again', () => {
  assert.deepEqual(
    suggested([
      'Barbell Bench Press - Medium Grip',
      'Incline Dumbbell Press',
      'Dips - Triceps Version',
    ]).list,
    ['Shoulder press: Dumbbell Shoulder Press', 'Side delts: Side Lateral Raise'],
  );
});

test('a pull day and a leg day get their own parts', () => {
  assert.deepEqual(suggested(['Wide-Grip Lat Pulldown']), {
    day: 'pull',
    list: ['Row: Bent Over Barbell Row', 'Biceps: Barbell Curl', 'Rear delts: Face Pull'],
  });
  assert.deepEqual(suggested(['Barbell Squat']), {
    day: 'leg',
    list: [
      'Hip hinge: Romanian Deadlift',
      'Hamstring curl: Lying Leg Curls',
      'Single leg: Dumbbell Lunges',
      'Calves: Standing Calf Raises',
    ],
  });
});

test('a bench press and a row make an upper body day: push and pull parts take turns', () => {
  assert.deepEqual(suggested(['Barbell Bench Press - Medium Grip', 'Bent Over Barbell Row']), {
    day: null,
    list: [
      'Upper chest: Barbell Incline Bench Press - Medium Grip',
      'Vertical pull: Pullups',
      'Shoulder press: Dumbbell Shoulder Press',
      'Biceps: Barbell Curl',
    ],
  });
});

test('the kind of day with the most exercises wins: face pulls on a pull day stay a pull day', () => {
  const { day, list } = suggested(['Pullups', 'Seated Cable Rows', 'Face Pull']);
  assert.equal(day, 'pull');
  assert.deepEqual(list, ['Biceps: Barbell Curl']);
});

test("a library without a part's classics suggests the closest fit, never one already in", () => {
  const noClassics = library.filter(
    (e) => !CLASSICS.includes(e.name) || e.name.startsWith('Barbell Bench'),
  );
  const { list } = suggested(['Barbell Bench Press - Medium Grip'], noClassics);
  assert.equal(list.length, 4);
  const names = list.map((line) => line.split(': ')[1]);
  for (const name of names) assert.ok(!CLASSICS.includes(name), name);
  assert.ok(!names.includes('Barbell Bench Press - Medium Grip'), 'already in the routine');
  assert.ok(names.includes('Seated Side Lateral Raise'), names.join(', '));
});

test('nothing to go on, nothing suggested: an empty routine, or only abs', () => {
  assert.deepEqual(suggestFor([], library), { day: null, suggestions: [] });
  assert.deepEqual(suggested(['Plank']), { day: null, list: [] });
});
