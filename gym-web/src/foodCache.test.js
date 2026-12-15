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

test("a meal's recent foods are asked for and kept apart from the other meals", async () => {
  let asked;
  globalThis.fetch = async (url) => {
    asked = String(url);
    return json('[{"name":"Oats"}]');
  };
  await loadRecentFood(tokenFor('5'), 'breakfast');
  assert.match(asked, /\/me\/food\/recent\?meal=breakfast$/);
  rememberUser(tokenFor('5'));
  assert.deepEqual(await loadRecentFood(null, 'breakfast'), [{ name: 'Oats' }]);
  assert.deepEqual(await loadRecentFood(null, 'dinner'), [], "not breakfast's");
  forgetFoods('5');
  assert.deepEqual(await loadRecentFood(null, 'breakfast'), [], 'forgotten with the rest');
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

test("a download still on its way when the member's foods are forgotten doesn't keep them", async () => {
  let answer;
  globalThis.fetch = () => new Promise((r) => (answer = r));
  const loading = loadSavedMeals(tokenFor('9'));
  forgetFoods('9');
  answer(json('[{"id":1,"name":"Shake","foods":[]}]'));
  assert.equal((await loading).length, 1, 'the sheet still gets its list');
  rememberUser(tokenFor('9'));
  assert.deepEqual(await loadSavedMeals(null), [], 'but none is kept on the phone');
  globalThis.fetch = async () => json('[{"id":2,"name":"Oats","foods":[]}]');
  await loadSavedMeals(tokenFor('9'));
  assert.equal((await loadSavedMeals(null)).length, 1, 'a download started after is kept as usual');
});
