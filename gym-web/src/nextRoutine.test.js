import { test } from 'node:test';
import assert from 'node:assert/strict';
import { nextRoutine } from './nextRoutine.js';

const r = (id, name, exercises = [{ exerciseId: 1 }]) => ({ id, name, exercises });
const w = (name, date) => ({ id: date, name, date });
// History, newest first
const history = [
  w('Push A', '2026-12-08T09:00:00'),
  w('Legs', '2026-12-06T09:00:00'),
  w('Pull A', '2026-12-05T09:00:00'),
  w('Push A', '2026-12-02T09:00:00'),
];

test('the routine done longest ago is next, dated by its latest workout', () => {
  const next = nextRoutine([r(1, 'Push A'), r(2, 'Pull A'), r(3, 'Legs')], history);
  assert.equal(next.routine.id, 2);
  assert.equal(next.last, '2026-12-05T09:00:00');
});

test('a routine never done comes first, the first such in the list', () => {
  const next = nextRoutine([r(1, 'Push A'), r(2, 'Arms'), r(3, 'Core')], history);
  assert.deepEqual([next.routine.id, next.last], [2, null]);
});

test('names match whatever the case and spaces at the ends', () => {
  const next = nextRoutine([r(1, ' push a '), r(2, 'LEGS')], history);
  assert.equal(next.routine.id, 2);
});

test('no routines, no next one', () => {
  assert.equal(nextRoutine([], history), null);
});

test("a routine whose exercises were all deleted can't be started, so it's never next", () => {
  assert.equal(nextRoutine([r(1, 'Arms', []), r(2, 'Legs')], history).routine.id, 2);
  assert.equal(nextRoutine([r(1, 'Arms', [])], history), null);
});
