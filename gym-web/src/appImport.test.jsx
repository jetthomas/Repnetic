import { expect, test } from 'vitest';
import toCsv from './exportCsv';
import {
  EXAMPLE_CSV,
  importId,
  matchExercises,
  newLog,
  newWorkouts,
  readWorkouts,
  workoutBody,
} from './importCsv';
import { IMPORT_NAMES } from './importNames';

// The Swift and Kotlin apps read and write the same CSV files (Importing.swift, Importing.kt): a copy of
// importNames.js goes to each, and what this site makes of some examples to each app's tests. After changing
// importNames.js, importCsv.js or exportCsv.js, write them again: npx vitest run src/appImport.test.jsx -u
const two = (n) => String(n).padStart(2, '0');
// A moment as the phone's own clock shows it, so the examples hold in any time zone
const local = (ms) => {
  const d = new Date(ms);
  const day = [d.getFullYear(), two(d.getMonth() + 1), two(d.getDate())].join('-');
  return `${day}T${[d.getHours(), d.getMinutes(), d.getSeconds()].map(two).join(':')}`;
};
const iso = (text) => new Date(text).toISOString();

const set = (weightKg, reps, more) => ({
  weightKg,
  reps,
  ...{ rir: null, side: null, type: null, bodyWeightKg: null, ...more },
});
const logged = (name, sets, more) => ({
  ...{ exerciseId: 1, name, equipment: null, supersetWithNext: false, notes: null },
  sets,
  ...more,
});
// An account's own log, as GET /me/export sends it, with each date as the clock showed it
const account = {
  workouts: [
    {
      ...{ id: 1, name: 'Push, heavy', date: '2026-05-11T18:30:00', sets: 4, durationSec: 3725 },
      notes: 'Felt "strong"\nand =fast',
      exercises: [
        logged(
          'Barbell Bench Press - Medium Grip',
          [set(40, 10, { type: 'warmup' }), set(82.5, 8, { rir: 2 })],
          { supersetWithNext: true, notes: '-Elbows in' },
        ),
        logged('Pullups', [set(10, 6, { bodyWeightKg: 80.25 })]),
      ],
    },
    {
      ...{ id: 2, name: '=Arms', date: '2026-05-12T07:05:00', sets: 2, durationSec: null },
      notes: null,
      exercises: [
        logged('Hammer Curls', [
          set(12, 10, { side: 'L' }),
          set(12, 9, { side: 'R', type: 'failure' }),
        ]),
        logged('Hammer Curls', [set(8, 15, { type: 'drop' })]),
      ],
    },
  ],
  food: [
    {
      date: '2026-05-11',
      meal: 'breakfast',
      name: '-Oats, raw',
      kcal: 389,
      proteinG: 16.9,
      carbsG: 66.3,
      fatG: 6.9,
    },
    {
      date: '2026-05-11',
      meal: 'snacks',
      name: 'Banana × 2',
      kcal: 210,
      proteinG: 2,
      carbsG: 54,
      fatG: 1,
    },
  ],
  bodyWeights: [{ date: '2026-05-11', kg: 80.25 }],
  water: [{ date: '2026-05-11', ml: 1750 }],
  measurements: [{ date: '2026-05-11', part: 'waist', cm: 84.5 }],
};
const own = toCsv({
  ...account,
  workouts: account.workouts.map((w) => ({ ...w, date: iso(w.date) })),
});

const files = {
  example: EXAMPLE_CSV,
  own,
  titleCase: `\uFEFFDate;Workout Name;Duration;Exercise Name;Set Order;Weight;Reps;RPE;Workout Notes\r
2026-05-11 18:30:15;Legs;1h 5m;Squat (Barbell);W;60;8;;\r
2026-05-11 18:30:15;Legs;1h 5m;Squat (Barbell);1;102,5;5;8;Good; day\r
2026-05-11 18:30:15;Legs;1h 5m;Squat (Barbell);Rest Timer;;;;\r
2026-05-11 18:30:15;Legs;1h 5m;"Curls ""Lying"", Leg";F;40;12;9.5;\r
2026-05-09;Pull;45m;Row;D;50;10;;\r
\r
2026-05-09;Pull;45m;Plank;1;0;0;;\r
`,
  snakeCase: `title,start_time,end_time,description,exercise_title,superset_id,set_type,weight_lbs,reps,rpe
"Upper","11 May 2026, 18:30","11 May 2026, 19:35","line one
line two","Bench Press (Barbell)",1,normal,175,8,
"Upper","11 May 2026, 18:30","11 May 2026, 19:35","","Lat Pulldown",1,dropset,100,12,
"Upper","11 May 2026, 18:30","11 May 2026, 19:35","","Lat Pulldown",,failure,90,12,7
"Late","11 May 2026, 20:00","11 May 2026, 19:35","","Dips",,warmup,,12,7`,
  zoned: `Date,Exercise Name,Reps
2026-05-11T18:30:00Z,Dips,8
2026-05-11T18:30:00+02:00,Dips,8`,
  onlyFood: toCsv({ workouts: [], food: account.food, bodyWeights: [] }),
  notOne: 'name,age\nSam,30',
  badDate: 'Date,Exercise Name,Reps\n2026-05-11 18:30,Dips,8\nyesterday,Dips,8',
  badLogDate: own.replace('2026-05-11,Breakfast', 'May,Breakfast'),
};
// A file whose times have a zone of their own gives the moment itself
const read = (name, text) => {
  const at = name === 'zoned' ? iso : local;
  try {
    const { workouts, ...rest } = readWorkouts(text);
    return { ...rest, workouts: workouts.map((w) => ({ ...w, start: at(w.start) })) };
  } catch (err) {
    return { error: err.message };
  }
};

const library = [
  ['Barbell Squat', 'barbell'],
  ['Front Barbell Squat', 'barbell'],
  ['Barbell Bench Press - Medium Grip', 'barbell'],
  ['Wide-Grip Lat Pulldown', 'cable'],
  ['Hammer Curls', 'dumbbell'],
  ['Dips - Triceps Version', 'body only'],
  ['Pullups', null],
  ['Barbell Guillotine Bench Press', 'barbell'],
  ['Overhead Press', 'barbell'],
  ['Preacher Hammer Dumbbell Curl', 'dumbbell'],
  ['Barbell Curl', 'barbell'],
  ['Pec Deck Fly', 'machine'],
  ['Butterfly', 'machine'],
  ['Butterfly (Pec Deck)', null],
].map(([name, equipment], i) => ({ id: i + 1, name, equipment }));
const names = [
  'Squat (Barbell)',
  'Bench Press',
  'Lat Pulldowns',
  'Hammer Curl',
  'DIPS',
  'Bench Press (Barbell)',
  'Overhead Press (Barbell)',
  'Overhead Press (Dumbbell)',
  'Hammer Curl (Dumbbell)',
  'Bicep Curl (Barbell)',
  'Chest Fly (Machine)',
  'Butterfly (Pec Deck)',
  'constructor',
  'Zercher',
  '(1)',
  '!',
];
const matched = matchExercises(names, library);

const long = {
  name: `Big\u202E ${'x'.repeat(210)}`,
  start: new Date('2026-05-11T18:30:00').getTime(),
  durationSec: 100000.4,
  notes: 'a\u0007b\nc',
  exercises: [
    { name: 'A', superset: '1', sets: [{ weight: 135, reps: 5, type: null, rir: 2 }] },
    { name: 'Skipped', superset: '1', sets: [{ weight: 1, reps: 5, type: null, rir: null }] },
    {
      name: 'B',
      superset: '1',
      notes: ' n ',
      sets: Array(60).fill({ weight: 45, reps: 5, type: 'drop', rir: null }),
    },
    { name: 'C', superset: '', sets: [{ weight: 9999, reps: 5, type: null, rir: null }] },
    ...Array.from({ length: 6 }, () => ({
      ...{ name: 'B', superset: '' },
      sets: Array(50).fill({
        weight: 20,
        reps: 5,
        type: null,
        rir: null,
        side: 'L',
        bodyWeightKg: 80,
      }),
    })),
  ],
};
const ids = new Map([
  ['A', 11],
  ['B', 12],
  ['C', 13],
]);
const bodies = [
  [long, 'lb'],
  [{ ...long, name: ' ', durationSec: null }, 'kg'],
  [{ ...long, exercises: [long.exercises[1]] }, 'kg'],
].map(([w, unit]) => {
  const body = workoutBody(w, unit, ids);
  return {
    workout: { ...w, start: local(w.start) },
    unit,
    is: body && { ...body, date: local(body.date) },
  };
});

const day = (date, more) => ({ date, ...more });
const eaten = (date, meal, name) => ({ ...account.food[0], date, meal, name });
const log = {
  food: [
    eaten('2026-05-11', 'breakfast', 'Oats'),
    ...Array.from({ length: 31 }, (_, i) => eaten('2026-05-12', 'lunch', `Food ${i}`)),
    eaten('2011-05-12', 'lunch', 'Old'),
  ],
  bodyWeights: [day('2026-05-11', { kg: 80 }), day('2026-05-12', { kg: 81 })],
  water: [day('2026-05-11', { ml: 100 }), day('2026-05-13', { ml: 300 })],
  measurements: [
    day('2026-05-11', { part: 'waist', cm: 80 }),
    day('2026-05-11', { part: 'arm', cm: 36 }),
  ],
};

test.each([
  [
    'swift',
    '../../Repnetic/Repnetic/import_names.json',
    '../../Repnetic/RepneticTests/import-cases.json',
  ],
  [
    'kotlin',
    '../../RepneticAndroid/app/src/main/res/raw/import_names.json',
    '../../RepneticAndroid/app/src/test/resources/import-cases.json',
  ],
])('the %s app reads and writes CSV files as this site does', async (app, copy, examples) => {
  const mine = readWorkouts(own).workouts;
  const cases = {
    today: '2027-01-01',
    files: Object.entries(files).map(([name, text]) => ({ name, text, is: read(name, text) })),
    library,
    matched: names.map((name) => [name, matched.get(name)?.name ?? null]),
    ids: Object.fromEntries(ids),
    bodies,
    importId: {
      ...{ start: 1778524200000, name: 'Push day ü' },
      is: await importId({ start: 1778524200000, name: 'Push day ü' }),
    },
    account,
    exported: own,
    // All of its own export is there already, and neither of them with another name
    fresh: [mine, mine.map((w) => ({ ...w, key: `${w.key}!` }))].map(
      (list) =>
        newWorkouts(list, {
          workouts: account.workouts.map((w) => ({ ...w, date: iso(w.date) })),
        }).length,
    ),
    log: { all: log, is: newLog(log, account, '2027-01-01') },
  };
  await expect(`${JSON.stringify(IMPORT_NAMES, null, 1)}\n`).toMatchFileSnapshot(copy);
  await expect(`${JSON.stringify(cases, null, 1)}\n`).toMatchFileSnapshot(examples);
});
