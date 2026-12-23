// Rules the app and the API each keep a copy of: the app needs them offline or before it asks, the
// API enforces them. Read from both sources, so changing one without the other fails here
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { MEALS } from './meals.js';
import { PARTS } from './measurements.js';
import { MUSCLES } from './muscles.js';
import { e1rm } from './progression.js';
import { repsCheck, setWeightCheck } from './setLimits.js';
import { SET_TYPES } from './setTypes.js';
import { ACTIVITIES, GOALS, gramsCheck, kcalCheck } from './targets.js';
import { bodyWeightCheck, heightCheck } from './units.js';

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

// The words a `const NAME: [&str; n] = [...];` lists, in Rust
const words = (source, name) => {
  const found = source.match(new RegExp(`const ${name}: \\[&str; \\d+\\] = \\[([^\\]]*)\\]`));
  assert.ok(found, `${name} is missing`);
  return found[1].match(/"[^"]*"/g).map((w) => w.slice(1, -1));
};

test('the choices the app offers are the ones the API takes', () => {
  const first = (list) => list.map(([value]) => value);
  assert.deepEqual(MUSCLES, words(api('exercises.rs'), 'MUSCLES'));
  assert.deepEqual(first(MEALS), words(api('nutrition.rs'), 'MEALS'));
  assert.deepEqual(first(GOALS), words(api('nutrition.rs'), 'GOALS'));
  assert.deepEqual(first(PARTS), words(api('nutrition.rs'), 'BODY_PARTS'));
  // null: a working set, which has no type
  assert.deepEqual(
    first(SET_TYPES).filter(Boolean).sort(),
    words(api('workouts.rs'), 'SET_TYPES').sort(),
  );
  assert.match(
    api('nutrition.rs'),
    new RegExp(`\\(1\\.\\.=${ACTIVITIES.length}\\)\\.contains\\(&a\\)`),
  );
});

// [from, to] of a `const NAME: RangeInclusive<..> = from..=to;`
const range = (source, name) => {
  const found = source.match(new RegExp(`const ${name}: [^=]+ = ([\\d._]+?)\\.\\.=([\\d._]+);`));
  assert.ok(found, `${name} is missing`);
  return found.slice(1).map((n) => Number(n.replaceAll('_', '')));
};

test('a number box takes what the API takes, and nothing past it', () => {
  const nutrition = api('nutrition.rs');
  const workouts = api('workouts.rs');
  for (const [source, name, check] of [
    [nutrition, 'WEIGHT_KG', (n) => bodyWeightCheck(n, 'kg')],
    [nutrition, 'HEIGHT_CM', heightCheck],
    [nutrition, 'KCAL_TARGET', kcalCheck],
    [nutrition, 'MACRO_TARGET_G', gramsCheck],
    [workouts, 'SET_KG', (n) => setWeightCheck(n, 'kg')],
    [workouts, 'REPS', repsCheck],
  ]) {
    const [from, to] = range(source, name);
    const ok = (n) => !check(String(n)).error;
    assert.deepEqual([from - 1, from, to, to + 1].map(ok), [false, true, true, false], name);
  }
});
