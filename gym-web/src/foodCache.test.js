import { test } from 'node:test';
import assert from 'node:assert/strict';
import fakeStorage from './fakeStorage.js';
import { forgetFoods, loadRecentFood, loadSavedMeals } from './foodCache.js';
import { rememberUser } from './outbox.js';

fakeStorage();

const json = (body) => new Response(body, { headers: { 'content-type': 'application/json' } });
const tokenFor = (id) => `x.${btoa(JSON.stringify({ sub: id }))}.y`;

test('signed in, the download is kept; offline (no token), the copy of the member who stayed logged in', async () => {
  globalThis.fetch = async () => json('[{"name":"Oats","kcal":300}]');
  assert.deepEqual(await loadRecentFood(tokenFor('7')), [{ name: 'Oats', kcal: 300 }]);
  globalThis.fetch = async () => assert.fail('offline mode never downloads');
  rememberUser(tokenFor('7'));
  assert.deepEqual(await loadRecentFood(null), [{ name: 'Oats', kcal: 300 }]);
  rememberUser(tokenFor('8'));
  assert.deepEqual(await loadRecentFood(null), [], "not another member's");
  assert.deepEqual(await loadSavedMeals(null), [], 'nothing kept yet');
});

test("forgetting one member's foods leaves the others", async () => {
  globalThis.fetch = async () => json('[{"id":1,"name":"Shake","foods":[]}]');
  await loadSavedMeals(tokenFor('7'));
  await loadSavedMeals(tokenFor('8'));
  forgetFoods('7');
  rememberUser(tokenFor('7'));
  assert.deepEqual(await loadSavedMeals(null), []);
  rememberUser(tokenFor('8'));
  assert.equal((await loadSavedMeals(null)).length, 1);
});
