import { test } from 'node:test';
import assert from 'node:assert/strict';
import { getExercises, login, refresh } from './api.js';

// What the next request gets back, and the time limit (ms) each request was sent with
let answer;
const limits = [];
globalThis.fetch = async () => answer();
AbortSignal.timeout = (ms) => {
  limits.push(ms);
  return new AbortController().signal;
};
const reply = (status, body, type) => () =>
  new Response(body, { status, headers: type ? { 'content-type': type } : {} });
const failure = (promise) =>
  promise.then(
    () => assert.fail('expected an error'),
    (err) => err,
  );

test("the API's own error text is shown as it is", async () => {
  answer = reply(400, 'That code didn’t match.', 'text/plain; charset=utf-8');
  const err = await failure(login('a@b.com', 'x', false));
  assert.equal(err.message, 'That code didn’t match.');
  assert.equal(err.status, 400);
});

test("a web page or an empty 500 from in between isn't shown as the message", async () => {
  // Cloudflare's page when the Mac or its tunnel is down, then the proxy's empty 500
  for (const [status, body, type] of [
    [530, '<!DOCTYPE html><html><title>Error 1033</title>…</html>', 'text/html; charset=UTF-8'],
    [500, '', 'text/plain'],
  ]) {
    answer = reply(status, body, type);
    const err = await failure(login('a@b.com', 'x', false));
    assert.equal(err.message, "BarMetric's server isn't answering. Try again in a minute.");
    assert.equal(err.status, status, 'the status stays, for the outbox and offline mode');
  }
});

test('the login check gives up after 6 s; the library waits as long as it is told', async () => {
  answer = reply(200, '{}', 'application/json');
  limits.length = 0;
  await refresh();
  await getExercises('t', 4000);
  await getExercises('t');
  assert.deepEqual(limits, [6000, 4000, 20000]);
});
