import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import toCsv from './exportCsv.js';
import {
  EXAMPLE_CSV,
  importId,
  matchExercises,
  newLog,
  newWorkouts,
  parseCsv,
  parseDate,
  parseDuration,
  readWorkouts,
  workoutBody,
} from './importCsv.js';
import { IMPORT_NAMES } from './importNames.js';

const TITLE_CASE = [
  'Date,Workout Name,Duration,Exercise Name,Set Order,Weight,Reps,Distance,Seconds,Notes,Workout Notes,RPE',
  '2026-05-11 18:30:00,Upper A,1h 5m,Bench Press (Barbell),W,60,10,,,,Felt strong,',
  '2026-05-11 18:30:00,Upper A,1h 5m,Bench Press (Barbell),1,"82,5",8,,,,Felt strong,8',
  '2026-05-11 18:30:00,Upper A,1h 5m,Plank,1,0,0,,60,,Felt strong,',
  '2026-05-11 18:30:00,Upper A,1h 5m,Pull Up,1,,12,,,,Felt strong,',
  '2026-05-09 07:00:00,Legs,45m,Squat (Barbell),1,100,5,,,,,9.5',
].join('\n');

const SNAKE_CASE = [
  'title,start_time,end_time,description,exercise_title,superset_id,exercise_notes,set_index,set_type,weight_lbs,reps,distance_miles,duration_seconds,rpe',
  'Push,"15 Jan 2026, 08:30","15 Jan 2026, 09:40",,Bench Press (Barbell),0,,0,warmup,95,10,,,',
  'Push,"15 Jan 2026, 08:30","15 Jan 2026, 09:40",,Bench Press (Barbell),0,,1,normal,185,8,,,',
  'Push,"15 Jan 2026, 08:30","15 Jan 2026, 09:40",,Bicep Curl (Dumbbell),0,,0,dropset,30,12,,,',
  'Push,"15 Jan 2026, 08:30","15 Jan 2026, 09:40",,Lateral Raise (Dumbbell),,,0,failure,20,15,,,',
].join('\r\n');

test('CSV cells: quotes, doubled quotes, line breaks inside quotes, semicolons', () => {
  assert.deepEqual(parseCsv('a,b\r\n"x, y","say ""hi"""\n'), [
    ['a', 'b'],
    ['x, y', 'say "hi"'],
  ]);
  assert.deepEqual(parseCsv('a;b\n"two\nlines";2,5'), [
    ['a', 'b'],
    ['two\nlines', '2,5'],
  ]);
  assert.deepEqual(parseCsv('﻿a\n\n'), [['a']]);
});

test('dates and lengths in the forms exports use', () => {
  assert.equal(parseDate('2026-05-11 18:30:00'), new Date(2026, 4, 11, 18, 30).getTime());
  assert.equal(parseDate('2026-05-11T18:30'), new Date(2026, 4, 11, 18, 30).getTime());
  assert.equal(parseDate('15 Jan 2026, 08:30'), new Date(2026, 0, 15, 8, 30).getTime());
  assert.equal(parseDate('2026-05-11T18:30:00Z'), Date.UTC(2026, 4, 11, 18, 30));
  assert.ok(Number.isNaN(parseDate('soon')));
  assert.equal(parseDuration('1h 5m'), 3900);
  assert.equal(parseDuration('45m'), 2700);
  assert.equal(parseDuration('01:02:00'), 3720);
  assert.equal(parseDuration(''), null);
});

test('a Title Case file: workouts by date and name, set types from Set Order, RPE as RIR', () => {
  const { workouts, unit, skipped } = readWorkouts(TITLE_CASE);
  assert.equal(unit, null, 'its weights have no unit, so the member is asked');
  assert.equal(skipped, 1, 'the plank has no reps');
  assert.deepEqual(
    workouts.map((w) => w.name),
    ['Legs', 'Upper A'],
    'oldest first',
  );
  const upper = workouts[1];
  assert.equal(upper.durationSec, 3900);
  assert.equal(upper.notes, 'Felt strong');
  assert.deepEqual(
    upper.exercises.map((e) => e.name),
    ['Bench Press (Barbell)', 'Pull Up'],
  );
  assert.deepEqual(upper.exercises[0].sets, [
    { weight: 60, reps: 10, type: 'warmup', rir: null },
    { weight: 82.5, reps: 8, type: null, rir: 2 },
  ]);
  assert.equal(upper.exercises[1].sets[0].weight, 0, 'a blank weight is bodyweight');
  assert.equal(workouts[0].exercises[0].sets[0].rir, 1, 'RPE 9.5 rounds to RIR 1');
});

test('a snake_case file: the unit from its weight column, set types and supersets', () => {
  const { workouts, unit } = readWorkouts(SNAKE_CASE);
  assert.equal(unit, 'lb');
  assert.equal(workouts.length, 1);
  const [push] = workouts;
  assert.equal(push.start, new Date(2026, 0, 15, 8, 30).getTime());
  assert.equal(push.durationSec, 70 * 60);
  assert.deepEqual(
    push.exercises.map((e) => [e.name, e.superset, e.sets.map((s) => s.type)]),
    [
      ['Bench Press (Barbell)', '0', ['warmup', null]],
      ['Bicep Curl (Dumbbell)', '0', ['drop']],
      ['Lateral Raise (Dumbbell)', '', ['failure']],
    ],
  );
});

test('a file with other columns is refused with a reason', () => {
  assert.throws(() => readWorkouts('Name,Calories\nOats,300'), /can't read this file/);
  assert.throws(
    () => readWorkouts('Date,Exercise Name,Reps\nlast tuesday,Squat,5'),
    /date on row 2/,
  );
});

test('names match the library exercise with the same words and the fewest others', () => {
  const library = [
    { id: 1, name: 'Barbell Bench Press - Medium Grip' },
    { id: 2, name: 'Barbell Incline Bench Press - Medium Grip' },
    { id: 3, name: 'Barbell Squat' },
    { id: 4, name: 'Barbell Full Squat' },
    { id: 5, name: 'Dumbbell Bicep Curl' },
  ];
  const found = matchExercises(
    ['Bench Press (Barbell)', 'Squat (Barbell)', 'Bicep Curls (Dumbbell)', 'Pull Up'],
    library,
  );
  assert.equal(found.get('Bench Press (Barbell)').id, 1);
  assert.equal(found.get('Squat (Barbell)').id, 3);
  assert.equal(found.get('Bicep Curls (Dumbbell)').id, 5, 'plurals match');
  assert.equal(found.get('Pull Up'), null);
});

test('"(Barbell)" can be the equipment of a library exercise, and a medium grip is the usual one', () => {
  const library = [
    { id: 1, name: 'Barbell Bench Press - Medium Grip', equipment: 'barbell' },
    { id: 2, name: 'Barbell Guillotine Bench Press', equipment: 'barbell' },
    { id: 3, name: 'Bench Press', equipment: 'barbell' },
    { id: 4, name: 'Hammer Curls', equipment: 'dumbbell' },
    { id: 5, name: 'Overhead Press', equipment: 'barbell' },
    { id: 6, name: 'Preacher Hammer Dumbbell Curl', equipment: 'dumbbell' },
  ];
  const ids = {
    'Bench Press (Barbell)': 1,
    'Bench Press': 3,
    'Barbell Bench Press - Medium Grip': 1,
    'Hammer Curl (Dumbbell)': 4,
    'Overhead Press (Barbell)': 5,
    'Overhead Press (Dumbbell)': undefined,
  };
  const found = matchExercises(Object.keys(ids), library);
  for (const [name, id] of Object.entries(ids)) assert.equal(found.get(name)?.id, id, name);
});

test("each of the other apps' names in the list finds its exercise in the whole library", () => {
  const library = ['../../exercises.json', '../../scripts/extra-exercises.json'].flatMap((path) =>
    JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8')),
  );
  const found = matchExercises(Object.keys(IMPORT_NAMES), library);
  for (const [theirs, ours] of Object.entries(IMPORT_NAMES))
    assert.equal(found.get(theirs)?.name, ours, theirs);
});

test("a member's own exercise with the other app's name comes before the list", () => {
  const library = [
    { id: 1, name: 'Pec Deck Fly', equipment: 'machine' },
    { id: 2, name: 'Chest Fly (Machine)', equipment: null },
  ];
  assert.equal(matchExercises(['Chest Fly (Machine)'], library).get('Chest Fly (Machine)').id, 2);
});

test('a workout body: kg from the file unit, skipped exercises out, supersets kept', () => {
  const [push] = readWorkouts(SNAKE_CASE).workouts;
  const ids = new Map([
    ['Bench Press (Barbell)', 1],
    ['Bicep Curl (Dumbbell)', 5],
  ]);
  const body = workoutBody(push, 'lb', ids);
  assert.equal(body.name, 'Push');
  assert.equal(body.durationSec, 4200);
  assert.deepEqual(
    body.exercises.map((e) => [e.exerciseId, e.supersetWithNext, e.sets.length]),
    [
      [1, true, 2],
      [5, false, 1],
    ],
    'Lateral Raise was skipped; bench and curl share superset 0',
  );
  assert.equal(body.exercises[0].sets[1].weightKg, 83.915, '185 lb');
  assert.equal(workoutBody(push, 'lb', new Map()), null, 'nothing left to save');
});

test('an imported workout keeps to the API limit of 300 sets in all', () => {
  const lift = (i, n) => ({
    name: `Lift ${i}`,
    superset: '',
    sets: Array.from({ length: n }, () => ({ weight: 50, reps: 5, rir: null, type: null })),
  });
  const exercises = [50, 50, 50, 50, 50, 40, 50, 50].map((n, i) => lift(i, n));
  const ids = new Map(exercises.map((e, i) => [e.name, i + 1]));
  const body = workoutBody({ name: 'Long one', start: 1, notes: '', exercises }, 'kg', ids);
  assert.deepEqual(
    body.exercises.map((e) => e.sets.length),
    [50, 50, 50, 50, 50, 40, 10],
    'the 7th is cut to the 10 that fit; the 8th has none left',
  );
});

test('an imported workout gets the same clientId every time, shaped like a UUID', async () => {
  const w = { start: 1, name: 'Push' };
  const id = await importId(w);
  assert.match(id, /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
  assert.equal(await importId({ ...w }), id);
  assert.notEqual(await importId({ ...w, name: 'Pull' }), id);
});

test('the example file shown on the import page imports as one workout', () => {
  const { workouts, unit, skipped } = readWorkouts(EXAMPLE_CSV);
  assert.equal(workouts.length, 1);
  assert.equal(workouts[0].name, 'Push day');
  assert.deepEqual(
    workouts[0].exercises.map((e) => [e.name, e.sets.length]),
    [
      ['Bench Press', 3],
      ['Push-up', 1],
    ],
  );
  assert.equal(workouts[0].exercises[0].sets[0].type, 'warmup', 'Set Order W');
  assert.equal(workouts[0].exercises[1].sets[0].weight, 0, 'a blank weight is bodyweight');
  assert.equal(unit, null, 'the member picks kg or lb');
  assert.equal(skipped, 0);
});

// What GET /me/export sends (getExport), with one of everything the file has to carry
const lift = (o = {}) => ({
  weightKg: 80,
  reps: 8,
  rir: null,
  side: null,
  type: null,
  bodyWeightKg: null,
  ...o,
});
const eaten = (date, meal, name) => ({
  date,
  meal,
  name,
  kcal: 420,
  proteinG: 18.5,
  carbsG: 62,
  fatG: 10,
});
const account = () => ({
  workouts: [
    {
      name: 'Friday workout',
      date: new Date(2026, 10, 20, 7, 5).toISOString(),
      durationSec: 3725,
      notes: 'Felt strong,\n"PB" soon',
      exercises: [
        {
          name: 'Bench press',
          notes: '- pause at the bottom',
          supersetWithNext: true,
          sets: [lift({ type: 'warmup', weightKg: 40 }), lift({ rir: 2 }), lift({ type: 'drop' })],
        },
        {
          name: 'Pullups',
          supersetWithNext: false,
          sets: [lift({ weightKg: 0, bodyWeightKg: 81.4 })],
        },
        // The same one twice in a row stays two
        {
          name: 'Lunge',
          supersetWithNext: false,
          sets: [lift({ side: 'L' }), lift({ side: 'R' })],
        },
        { name: 'Lunge', supersetWithNext: false, sets: [lift({ type: 'failure' })] },
      ],
    },
    // The same day and default name, later on
    {
      name: 'Friday workout',
      date: new Date(2026, 10, 20, 18, 30).toISOString(),
      durationSec: null,
      notes: null,
      exercises: [{ name: 'Bench press', supersetWithNext: false, sets: [lift()] }],
    },
  ],
  food: [
    eaten('2026-11-19', 'breakfast', '=Oats, "big"'),
    eaten('2026-11-19', 'snacks', 'Apple'),
    eaten('2026-11-20', 'breakfast', 'Toast'),
  ],
  bodyWeights: [{ date: '2026-11-19', kg: 81.4 }],
  water: [{ date: '2026-11-19', ml: 1750 }],
  measurements: [{ date: '2026-11-19', part: 'waist', cm: 82.5 }],
});
const nothing = { workouts: [], food: [], bodyWeights: [], water: [], measurements: [] };

test("Repnetic's own export comes back as it was", () => {
  const was = account();
  const { workouts, unit, skipped, log } = readWorkouts(`\uFEFF${toCsv(was)}`);
  assert.equal(unit, 'kg', 'nothing to ask');
  assert.equal(skipped, 0);
  const ids = new Map([
    ['Bench press', 1],
    ['Pullups', 2],
    ['Lunge', 3],
  ]);
  const back = newWorkouts(workouts, nothing).map((w) => workoutBody(w, unit, ids));
  assert.deepEqual(
    back,
    was.workouts.map((w) => ({
      name: w.name,
      date: w.date,
      notes: w.notes ?? '',
      durationSec: w.durationSec,
      exercises: w.exercises.map((e) => ({
        exerciseId: ids.get(e.name),
        sets: e.sets,
        notes: e.notes ?? '',
        supersetWithNext: e.supersetWithNext,
      })),
    })),
  );
  const { food, bodyWeights, water, measurements, ...rest } = newLog(log, nothing, '2026-12-24');
  assert.deepEqual(
    food.flatMap(({ foods, ...at }) => foods.map((f) => ({ ...at, ...f }))),
    was.food,
  );
  assert.deepEqual(
    food.map((m) => [m.date, m.meal, m.foods.length]),
    [
      ['2026-11-19', 'breakfast', 1],
      ['2026-11-19', 'snacks', 1],
      ['2026-11-20', 'breakfast', 1],
    ],
  );
  assert.deepEqual(
    { bodyWeights, water, measurements },
    { bodyWeights: was.bodyWeights, water: was.water, measurements: was.measurements },
  );
  assert.deepEqual(rest, { there: 0, old: 0 });
});

test('only what the account has not got is saved, and a number changed since is left alone', () => {
  const { workouts, log } = readWorkouts(toCsv(account()));
  const all = account();
  assert.deepEqual(newWorkouts(workouts, all), [], 'the same account: no workout twice');
  assert.equal(newLog(log, all, '2026-12-24').there, 6);
  // The evening workout, a day's breakfast and the weigh-in went by mistake; the waist was put right
  const now = {
    ...all,
    workouts: all.workouts.slice(0, 1),
    food: all.food.slice(0, 2),
    bodyWeights: [],
    measurements: [{ date: '2026-11-19', part: 'waist', cm: 80 }],
  };
  assert.deepEqual(
    newWorkouts(workouts, now).map((w) => w.start),
    [new Date(2026, 10, 20, 18, 30).getTime()],
  );
  const left = newLog(log, now, '2026-12-24');
  assert.deepEqual(
    left.food.map((m) => m.foods[0].name),
    ['Toast'],
  );
  assert.equal(left.bodyWeights.length, 1);
  assert.equal(left.measurements.length, 0);
});

test('a big meal goes 30 foods at a time, an old log comes back, and only what is over 10 years old is left out', () => {
  const food = Array.from({ length: 35 }, (_, i) => eaten('2026-11-19', 'lunch', `Food ${i}`));
  const { log } = readWorkouts(
    toCsv({
      ...nothing,
      food: [eaten('2016-11-01', 'lunch', 'Too old'), eaten('2023-11-01', 'lunch', 'Old'), ...food],
    }),
  );
  const left = newLog(log, nothing, '2026-12-24');
  assert.deepEqual(
    left.food.map((m) => m.foods.length),
    [1, 30, 5],
  );
  assert.equal(left.old, 1);
});

// The export as it was before it had notes and start times (up to December 2026)
test('an older Repnetic export still reads, and its workouts are matched by day and name', () => {
  const csv = [
    'Workouts',
    'Date,Workout,Exercise,Set,Set type,Side,Weight (kg),Body weight (kg),Reps,RIR',
    '2026-11-20,Friday workout,Bench press,1,Warm-up,,40,,8,',
    '',
    'Calories',
    'Date,Meal,Food,kcal,Protein (g),Carbs (g),Fat (g)',
  ].join('\r\n');
  const { workouts, log } = readWorkouts(csv);
  assert.equal(workouts[0].exercises[0].sets[0].type, 'warmup');
  assert.deepEqual(log.food, []);
  assert.deepEqual(newWorkouts(workouts, account()), []);
  assert.equal(newWorkouts(workouts, nothing).length, 1);
});
