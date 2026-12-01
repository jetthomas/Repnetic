import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { isOneSided, ONE_SIDED_EXERCISES } from './oneSided.js';

const library = JSON.parse(
  readFileSync(new URL('../../exercises.json', import.meta.url), 'utf8'),
).map((x) => x.name);

test('every exercise on the list is in the library, spelled as it is there', () => {
  const names = new Set(library);
  assert.deepEqual(
    [...ONE_SIDED_EXERCISES].filter((n) => !names.has(n)),
    [],
  );
});

test("the words for members' own exercises add no library exercise the list left out", () => {
  assert.deepEqual(
    library.filter((n) => isOneSided(n) && !ONE_SIDED_EXERCISES.has(n)),
    [],
  );
});

test('one-sided: what can be done one arm or leg at a time, from the list or by the name', () => {
  for (const name of [
    'Dumbbell Bicep Curl',
    'Hammer Curls',
    'Side Lateral Raise',
    'Leg Press',
    'Cable Crossover',
    'Barbell Walking Lunge',
    'Single-arm landmine press', // a member's own
  ]) {
    assert.ok(isOneSided(name), name);
  }
  for (const name of [
    'Barbell Squat',
    'Dumbbell Squat',
    'Two-Arm Kettlebell Row',
    'Triceps Pushdown - Rope Attachment',
    'Pullups',
  ]) {
    assert.ok(!isOneSided(name), name);
  }
});
