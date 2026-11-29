import { test } from 'node:test';
import assert from 'node:assert/strict';
import fakeStorage from './fakeStorage.js';
import { forgetExercises, keepExercises, keptExercises } from './exerciseCache.js';

fakeStorage();

test("each member's library is kept apart, and forgetting one leaves the others", () => {
  assert.equal(keptExercises('7'), null, 'nothing kept yet');
  keepExercises('7', [{ id: 1, name: 'Squat' }]);
  keepExercises('8', [{ id: 2, name: 'Row' }]);
  assert.deepEqual(keptExercises('7'), [{ id: 1, name: 'Squat' }]);
  forgetExercises('7');
  assert.equal(keptExercises('7'), null);
  assert.deepEqual(keptExercises('8'), [{ id: 2, name: 'Row' }]);
});
