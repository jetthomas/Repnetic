import { test } from 'node:test';
import assert from 'node:assert/strict';
import toCsv from './exportCsv.js';

const empty = { workouts: [], food: [], bodyWeights: [] };
const lines = (data) => toCsv({ ...empty, ...data }).split('\r\n');

test('a section each for workouts, calories, body weight, water and measurements, with their own headings', () => {
  const out = lines({
    // Midday on this machine (no Z), so the local date is the 20th whatever its time zone: at
    // midday UTC, one 12 or more hours ahead (New Zealand in summer) reads the 21st
    workouts: [
      {
        name: 'Push day',
        date: '2026-11-20T12:00:00',
        durationSec: 3725,
        notes: 'Felt strong',
        exercises: [
          {
            name: 'Bench press',
            notes: 'Pause at the bottom',
            sets: [
              { weightKg: 80, reps: 8, rir: 2, side: null, type: 'warmup' },
              { weightKg: 80, reps: 7, rir: null, side: null, type: null },
            ],
          },
          {
            name: 'Pullups',
            sets: [{ weightKg: 20, reps: 6, rir: null, side: null, type: null, bodyWeightKg: 80 }],
          },
        ],
      },
    ],
    food: [
      {
        date: '2026-11-19',
        meal: 'breakfast',
        name: 'Oats',
        kcal: 420,
        proteinG: 18,
        carbsG: 62,
        fatG: 10,
      },
    ],
    bodyWeights: [{ date: '2026-11-21', kg: 80.5 }],
    water: [{ date: '2026-11-21', ml: 1750 }],
    measurements: [{ date: '2026-11-21', part: 'waist', cm: 82.5 }],
  });
  assert.deepEqual(out, [
    'Workouts',
    'Date,Workout,Exercise,Set,Set type,Side,Weight (kg),Body weight (kg),Reps,RIR,Notes,Start time,Duration,Superset,Workout notes',
    '2026-11-20,Push day,Bench press,1,Warm-up,,80,,8,2,Pause at the bottom,12:00,1:02:05,,Felt strong',
    '2026-11-20,Push day,Bench press,2,,,80,,7,,,12:00,1:02:05,,',
    '2026-11-20,Push day,Pullups,1,,,20,80,6,,,12:00,1:02:05,,',
    '',
    'Calories',
    'Date,Meal,Food,kcal,Protein (g),Carbs (g),Fat (g)',
    '2026-11-19,Breakfast,Oats,420,18,62,10',
    '',
    'Body weight',
    'Date,Weight (kg)',
    '2026-11-21,80.5',
    '',
    'Water',
    'Date,Water (ml)',
    '2026-11-21,1750',
    '',
    'Measurements',
    'Date,Body part,Measurement (cm)',
    '2026-11-21,Waist,82.5',
  ]);
  // Nothing logged still gives every section its headings, even from an API too old to send water
  // or measurements
  assert.equal(lines({}).length, 14);
});

test('quotes commas and quotes, and stops text being read as a formula', () => {
  const food = (name) => ({
    date: '2026-11-19',
    meal: 'lunch',
    name,
    kcal: 1,
    proteinG: 0,
    carbsG: 0,
    fatG: 0,
  });
  const out = lines({
    food: [food('Rice, beans'), food('5" sub'), food('=HYPERLINK("x")')],
  });
  const [comma, quote, formula] = out.slice(out.indexOf('Calories') + 2);
  assert.match(comma, /,"Rice, beans",/);
  assert.match(quote, /,"5"" sub",/);
  assert.match(formula, /,"'=HYPERLINK\(""x""\)",/);
});
