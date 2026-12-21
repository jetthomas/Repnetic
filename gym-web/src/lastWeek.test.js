import { test } from 'node:test';
import assert from 'node:assert/strict';
import lastWeek from './lastWeek.js';

const today = new Date('2026-12-21T18:00:00');
const on = (day, sets, durationSec = null) => ({
  date: new Date(`${day}T09:00:00`).toISOString(),
  sets,
  durationSec,
});

test('counts today and the 6 days before it, and nothing older or later', () => {
  const workouts = [
    on('2026-12-22', 9, 600), // tomorrow
    on('2026-12-21', 20, 3600),
    on('2026-12-15', 10, 1800),
    on('2026-12-14', 99, 9999), // 7 days back
  ];
  assert.deepEqual(lastWeek(workouts, today), { workouts: 2, sets: 30, durationSec: 5400 });
});

test('a workout logged afterwards adds its sets but no time', () => {
  assert.deepEqual(lastWeek([on('2026-12-20', 12)], today), {
    workouts: 1,
    sets: 12,
    durationSec: 0,
  });
});

test('nothing in the last 7 days', () => {
  assert.deepEqual(lastWeek([on('2026-12-01', 12, 600)], today), {
    workouts: 0,
    sets: 0,
    durationSec: 0,
  });
});
