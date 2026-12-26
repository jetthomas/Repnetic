import { mock, test } from 'node:test';
import assert from 'node:assert/strict';
import fakeStorage from './fakeStorage.js';
import { forgetExercises, keepExercises, keptExercises, loadLibrary } from './exerciseCache.js';

fakeStorage();

// What the next download does, and the time limit (ms) each was given
let download;
const limits = [];
globalThis.fetch = async () => download();
AbortSignal.timeout = (ms) => {
  limits.push(ms);
  return new AbortController().signal;
};
const token = `x.${btoa(JSON.stringify({ sub: '9' }))}.y`;

test('with a copy kept, weak signal waits 4 s for the library, then uses the copy', async () => {
  // Nothing kept yet: the full wait, and the download is kept
  download = async () =>
    new Response('[{"id":1,"name":"Squat"}]', { headers: { 'content-type': 'application/json' } });
  limits.length = 0;
  assert.deepEqual(await loadLibrary(token), [{ id: 1, name: 'Squat' }]);
  // Now kept: 4 s, and when the download gives up, the copy
  download = async () => {
    throw new DOMException('The operation timed out.', 'TimeoutError');
  };
  assert.deepEqual(await loadLibrary(token), [{ id: 1, name: 'Squat' }]);
  assert.deepEqual(limits, [20000, 4000]);
  forgetExercises('9');
});

test('a damaged copy counts as none, and a full phone still gets the library', async () => {
  localStorage.setItem('exercises-9', '[{"id":1,"na');
  assert.equal(keptExercises('9'), null);
  const setItem = mock.method(localStorage, 'setItem', () => {
    throw new DOMException('full', 'QuotaExceededError');
  });
  download = async () =>
    new Response('[{"id":2,"name":"Row"}]', { headers: { 'content-type': 'application/json' } });
  assert.deepEqual(await loadLibrary(token), [{ id: 2, name: 'Row' }]);
  setItem.mock.restore();
  forgetExercises('9');
});

test("each member's library is kept apart, and forgetting one leaves the others", () => {
  assert.equal(keptExercises('7'), null, 'nothing kept yet');
  keepExercises('7', [{ id: 1, name: 'Squat' }]);
  keepExercises('8', [{ id: 2, name: 'Row' }]);
  assert.deepEqual(keptExercises('7'), [{ id: 1, name: 'Squat' }]);
  forgetExercises('7');
  assert.equal(keptExercises('7'), null);
  assert.deepEqual(keptExercises('8'), [{ id: 2, name: 'Row' }]);
});
