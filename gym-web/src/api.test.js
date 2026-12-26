import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  createWorkout,
  getExercises,
  getExport,
  login,
  refresh,
  reportError,
  setOnSessionExpired,
} from './api.js';

// What the next request gets back, and the time limit (ms) each request was sent with
let answer;
const limits = [];
globalThis.fetch = async (...args) => answer(...args);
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
  // Cloudflare's page when the API or its tunnel is down, then the proxy's empty 500
  for (const [status, body, type] of [
    [530, '<!DOCTYPE html><html><title>Error 1033</title>…</html>', 'text/html; charset=UTF-8'],
    [500, '', 'text/plain'],
  ]) {
    answer = reply(status, body, type);
    const err = await failure(login('a@b.com', 'x', false));
    assert.equal(err.message, "Repnetic's server isn't answering. Try again in a minute.");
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

test('crash reports: each message once, at most 5 a visit, and a failed send is dropped', async () => {
  const sent = [];
  answer = (url, init) => {
    sent.push(JSON.parse(init.body).message);
    return sent.length === 1 ? Promise.reject(new TypeError('offline')) : reply(204, null)();
  };
  const boom = new Error('boom');
  reportError('crash', boom);
  reportError('crash', boom);
  reportError('rejection', 'a plain string');
  for (const n of [1, 2, 3, 4, 5]) reportError('error', new Error(`e${n}`));
  await new Promise((r) => setTimeout(r));
  assert.deepEqual(sent, ['boom', 'a plain string', 'e1', 'e2', 'e3']);
});

test('a request whose hour ran out is sent again with the new token, one renewal for them all', async () => {
  const sent = [];
  answer = (url, init) => {
    sent.push([init.headers.Authorization, init.body]);
    return init.headers.Authorization === 'Bearer new'
      ? reply(200, '{"id":1}', 'application/json')()
      : reply(401, 'not logged in', 'text/plain')();
  };
  let renewals = 0;
  setOnSessionExpired(async (old) => {
    assert.equal(old, 'old');
    renewals += 1;
    return 'new';
  });
  const saves = await Promise.all([
    createWorkout('old', { name: 'A' }),
    createWorkout('old', { name: 'B' }),
  ]);
  assert.deepEqual(saves, [{ id: 1 }, { id: 1 }]);
  assert.equal(renewals, 1);
  assert.equal(sent.length, 4);
  assert.equal(sent[2][1], '{"name":"A"}', 'with the same body');
});

test('a second 401 is the answer: no loop. Logged out, or no signal to renew, is said as it is', async () => {
  let calls = 0;
  answer = () => {
    calls += 1;
    return reply(401, "That sign-in didn't work.", 'text/plain')();
  };
  setOnSessionExpired(async () => 'new');
  assert.equal((await failure(createWorkout('old', {}))).status, 401);
  assert.equal(calls, 2);
  setOnSessionExpired(async () => null);
  assert.equal((await failure(createWorkout('old', {}))).status, 401);
  assert.equal(calls, 3, 'not sent again once logged out');
  setOnSessionExpired(async () => {
    throw new Error("Couldn't connect.");
  });
  const err = await failure(createWorkout('old', {}));
  assert.equal(err.status, undefined, 'the outbox reads no status as no signal, and tries again');
});

test('an export asks for every page and puts the oldest first', async () => {
  const asked = [];
  const pages = [
    { workouts: [{ id: 3 }], food: [{ id: 9 }], more: true, pages: 2 },
    { workouts: [{ id: 1 }, { id: 2 }], food: [], more: false },
  ];
  answer = (url) => {
    asked.push(url);
    return reply(200, JSON.stringify(pages[asked.length - 1]), 'application/json')();
  };
  const sofar = [];
  assert.deepEqual(await getExport('t', (...at) => sofar.push(at)), {
    workouts: [{ id: 1 }, { id: 2 }, { id: 3 }],
    food: [{ id: 9 }],
  });
  assert.deepEqual(asked, ['/api/me/export?page=0&count=true', '/api/me/export?page=1']);
  assert.deepEqual(
    sofar,
    [
      [1, 2],
      [2, 2],
    ],
    'how far along, for its percentage',
  );
  // An API from before pages sends everything it has at once
  asked.length = 0;
  pages[0] = { workouts: [], food: [{ id: 9 }] };
  assert.deepEqual(await getExport('t'), { workouts: [], food: [{ id: 9 }] });
  assert.equal(asked.length, 1);
});
