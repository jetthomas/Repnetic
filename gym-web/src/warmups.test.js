import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LB_PLATES, PLATES } from './plates.js';
import warmups from './warmups.js';

const kg = (work) => warmups(work, 20, PLATES).map((s) => [s.weight, s.reps]);
const lb = (work) => warmups(work, 45, LB_PLATES).map((s) => [s.weight, s.reps]);

test('the empty bar, then 40%, 60% and 80% of the working weight', () => {
  assert.deepEqual(kg(100), [
    [20, 10],
    [40, 5],
    [60, 3],
    [80, 2],
  ]);
});

test('weights round down to the plates, and one no heavier than the set before is left out', () => {
  // 40% and 60% (12 and 18 kg) come out as the bar alone; 80% is 24, and 22.5 is what plates make
  assert.deepEqual(kg(30), [
    [20, 10],
    [22.5, 2],
  ]);
});

test('in lb they round to lb plates, whose smallest is 2.5', () => {
  // 60% is 93 lb: 92.5 on kg-style 1.25s, but 90 on lb plates
  assert.deepEqual(lb(155), [
    [45, 10],
    [60, 5],
    [90, 3],
    [120, 2],
  ]);
});

test('a working weight of the bar or less needs no warm-up', () => {
  assert.deepEqual(kg(15), []);
  assert.deepEqual(kg(20), []);
  assert.deepEqual(kg(0), [], 'no weight yet');
});
