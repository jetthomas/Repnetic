import { mock, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  addFood,
  addWater,
  createRoutine,
  createWorkout,
  getExercises,
  getExport,
  login,
  refresh,
  reportError,
  saveHealth,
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

test('an answer cut off halfway reads as no connection, not as the browser words it', async () => {
  answer = async () =>
    new Response(
      new ReadableStream({
        start(c) {
          c.enqueue(new TextEncoder().encode('[{"id":1'));
          c.error(new TypeError('Failed to fetch'));
        },
      }),
      { headers: { 'content-type': 'application/json' } },
    );
  const err = await failure(getExercises('t'));
  assert.equal(err.message, "Couldn't connect. Check your internet and try again.");
  assert.equal(err.status, undefined, 'so it is tried again');
});

test('something added with no answer keeps its id when it is sent again, for a while', async () => {
  mock.timers.enable({ apis: ['Date'] });
  const ids = [];
  const answers = [];
  answer = async (url, init) => {
    ids.push(JSON.parse(init.body).clientId);
    const status = answers.shift();
    if (!status) throw new TypeError('Failed to fetch');
    return new Response(null, { status });
  };
  const send = (status, name = 'Oats') => {
    answers.push(status);
    return addFood('t', { name }).catch(() => {});
  };
  await send(undefined); // the answer is lost
  await send(502); // the member's second tap, then a third
  await send(201);
  assert.match(ids[0], /^[0-9a-f-]{36}$/);
  assert.deepEqual([ids[1], ids[2]], [ids[0], ids[0]]);
  await send(201); // another bowl
  assert.notEqual(ids[3], ids[0]);
  await send(400); // refused, so not added
  await send(201);
  assert.notEqual(ids[5], ids[4]);
  await send(undefined);
  await send(201, 'Milk');
  assert.notEqual(ids[7], ids[6], 'something else has its own');
  mock.timers.tick(3 * 60_000);
  await send(201); // long after: a second helping
  assert.notEqual(ids[8], ids[6]);
  mock.timers.reset();
});

test('a routine and water get an id too, and a food from the outbox keeps its own', async () => {
  const sent = [];
  answer = async (url, init) => {
    sent.push([init.method, url, JSON.parse(init.body)]);
    return new Response(null, { status: 201 });
  };
  await createRoutine('t', { name: 'Push' });
  await addWater('t', '2026-12-27', -250);
  await addFood('t', { clientId: 'mine', name: 'Oats' });
  const [routine, water, food] = sent.map(([method, url, { clientId, ...body }]) => {
    assert.equal(method, 'POST');
    return [url, clientId, body];
  });
  assert.equal(routine[1].length, 36);
  assert.deepEqual([water[0], water[2]], ['/api/me/water', { date: '2026-12-27', ml: -250 }]);
  assert.equal(water[1].length, 36);
  assert.equal(food[1], 'mine');
});

test('a calorie profile goes with the targets its form opened with', async () => {
  let sent;
  answer = async (url, init) => {
    sent = JSON.parse(init.body);
    return new Response(null, { status: 204 });
  };
  await saveHealth('t', { goal: 'lose' }, { goal: 'bulk', kcalTarget: 2600, heightCm: 170 });
  const none = { kcalTarget: null, proteinTargetG: null, carbsTargetG: null, fatTargetG: null };
  assert.deepEqual(sent, { goal: 'lose', was: { ...none, goal: 'bulk', kcalTarget: 2600 } });
  await saveHealth('t', { goal: 'lose' }, null);
  assert.deepEqual(sent.was, { ...none, goal: null });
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
