// Rules the app and the API each keep a copy of: the app needs them offline or before it asks, the
// API enforces them. Read from both sources, so changing one without the other fails here
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { e1rm } from './progression.js';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');
// The number a `const NAME ... = n;` gives, in Rust or JavaScript
const constant = (source, name) => {
  const found = source.match(new RegExp(`const ${name}(?::[^=]+)? = (\\d+);`));
  assert.ok(found, `${name} is missing`);
  return Number(found[1]);
};
const api = (file) => read(`../../gym-api/src/${file}`);

test('the one-rep max is the API’s formula (Epley, with the body weight already in kg)', () => {
  assert.match(
    api('workouts.rs'),
    /EST_1RM: &str = "\(s\.WeightKg \+ ISNULL\(s\.BodyWeightKg, 0\)\) \* \(1 \+ s\.Reps \/ 30e0\)"/,
  );
  assert.equal(e1rm(100, 30), 200);
  assert.equal(e1rm(60, 0), 60);
});

test('free members’ limits are the API’s', () => {
  assert.equal(
    constant(read('./RoutineList.jsx'), 'FREE_ROUTINES'),
    constant(api('routines.rs'), 'FREE_ROUTINES'),
  );
  assert.equal(
    constant(read('./ExerciseLibrary.jsx'), 'FREE_OWN_EXERCISES'),
    constant(api('exercises.rs'), 'FREE_OWN_EXERCISES'),
  );
});

test('an import batch is the size the API takes', () => {
  assert.equal(
    constant(read('./api.js'), 'IMPORT_BATCH'),
    constant(api('workouts.rs'), 'IMPORT_BATCH'),
  );
});
