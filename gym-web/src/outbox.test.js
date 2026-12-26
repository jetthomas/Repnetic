import { beforeEach, mock, test } from 'node:test';
import assert from 'node:assert/strict';
import fakeStorage from './fakeStorage.js';
import {
  drop,
  endSession,
  flush,
  forget,
  isWaiting,
  onOutboxChange,
  queue,
  queueFood,
  rememberUser,
  reopen,
  userIdOf,
} from './outbox.js';

// Just enough of the browser for outbox.js: a localStorage and a window to send events on
const store = fakeStorage();
globalThis.window = new EventTarget();

const failWith = (status) => async () => {
  throw Object.assign(new Error('refused'), { status });
};
// A login token for user `id`: only its middle part is read. Out of A–Z order on purpose:
// `token` calls it while the file loads, so it has to come first
const tokenFor = (id) => `x.${btoa(JSON.stringify({ sub: id }))}.y`;
const token = tokenFor('7');
const waiting = () => JSON.parse(localStorage.getItem('outbox'));
const workout = (clientId) => ({ clientId, name: 'Push', exercises: [] });

// Fake, so a retry a test leaves waiting never fires on its own (flush keeps one at most), and the
// clock moves only with mock.timers.tick (a 429 holds a kind back for 30 s)
mock.timers.enable({ apis: ['setTimeout', 'Date'] });

// endSession: no retry or 429 hold left from the test before
beforeEach(() => {
  store.clear();
  endSession();
});
// The next turn of the event loop; setTimeout is fake here
const nextTask = () => new Promise((r) => globalThis.setImmediate(r));

test('a sent workout leaves the outbox', async () => {
  queue(token, workout('a'));
  await flush(token, async () => {});
  assert.deepEqual(waiting(), []);
});

test('each Finish has an id of its own, the same however often it is sent', async () => {
  const ids = [];
  const send = async (_t, w) => {
    ids.push(w.saveId);
    if (ids.length === 1) throw new Error('no answer');
  };
  queue(token, workout('a'));
  await flush(token, send);
  await flush(token, send);
  queue(token, workout('a')); // finished on this device too, after another
  await flush(token, send);
  assert.equal(ids[0].length, 36);
  assert.equal(ids[1], ids[0]);
  assert.notEqual(ids[2], ids[0]);
});

test('no signal, a server error or an expired login keep it for the next try', async () => {
  for (const status of [undefined, 500, 401, 429]) {
    store.clear();
    queue(token, workout('a'));
    await flush(token, failWith(status));
    assert.equal(waiting()[0].error, undefined, `status ${status}`);
  }
});

test('no signal or a busy server tries again in 30 s; an expired login or a refusal does not', async () => {
  for (const status of [undefined, 503]) {
    store.clear();
    queue(token, workout('a'));
    let tries = 0;
    let sent;
    const done = new Promise((r) => (sent = r));
    await flush(token, async () => {
      tries += 1;
      if (tries === 1) throw Object.assign(new Error('no signal'), { status });
      sent();
    });
    mock.timers.tick(29_999);
    assert.equal(tries, 1, `status ${status}: not yet`);
    mock.timers.tick(1);
    await done;
    await nextTask();
    assert.deepEqual(waiting(), [], `status ${status}: sent on the retry`);
  }
  for (const status of [401, 400]) {
    store.clear();
    queue(token, workout('a'));
    let tries = 0;
    await flush(token, async () => {
      tries += 1;
      throw Object.assign(new Error('refused'), { status });
    });
    mock.timers.tick(60_000);
    await nextTask();
    assert.equal(tries, 1, `status ${status}: no retry`);
  }
});

test('signing out stops the retry, so the old token is never sent again', async () => {
  queue(token, workout('a'));
  let tries = 0;
  await flush(token, async () => {
    tries += 1;
    throw new Error('no signal');
  });
  endSession();
  mock.timers.tick(60_000);
  await nextTask();
  assert.equal(tries, 1);
});

test('a refused workout is marked, and the ones behind it still send', async () => {
  queue(token, workout('a'));
  queue(token, workout('b'));
  const sent = [];
  await flush(token, async (_, w) => {
    if (w.clientId === 'a') throw Object.assign(new Error('bad weight'), { status: 422 });
    sent.push(w.clientId);
  });
  assert.deepEqual(sent, ['b']);
  assert.deepEqual(
    waiting().map((i) => i.error),
    ['bad weight'],
  );
});

// Coming back online and finishing a workout can both start a flush at the same moment
test('two flushes at once send each workout once', async () => {
  queue(token, workout('a'));
  const sent = [];
  const slowSend = async (_, w) => {
    sent.push(w.clientId);
    await nextTask();
  };
  await Promise.all([flush(token, slowSend), flush(token, slowSend)]);
  assert.deepEqual(sent, ['a']);
  assert.deepEqual(waiting(), []);
});

// Finishing a workout while an earlier flush still waits on bad signal must not leave it behind
test('a workout queued during a flush is sent by that flush', async () => {
  queue(token, workout('a'));
  const sent = [];
  let release;
  const first = flush(token, async (_, w) => {
    sent.push(w.clientId);
    if (w.clientId === 'a') await new Promise((r) => (release = r));
  });
  queue(token, workout('b'));
  await flush(token, async () => assert.fail('a second flush must not run alongside the first'));
  release();
  await first;
  assert.deepEqual(sent, ['a', 'b']);
  assert.deepEqual(waiting(), []);
});

test("another member's workouts stay on the phone", async () => {
  queue(tokenFor('8'), workout('a'));
  let sent = false;
  await flush(token, async () => {
    sent = true;
  });
  assert.equal(sent, false);
  assert.equal(waiting().length, 1);
});

test("discarding removes only this member's refused workouts", async () => {
  queue(token, workout('a'));
  queue(token, workout('b'));
  queue(tokenFor('8'), workout('c'));
  await flush(token, async (_, w) => {
    if (w.clientId === 'a') throw Object.assign(new Error('bad weight'), { status: 400 });
    throw new Error('no signal');
  });
  drop(token);
  assert.deepEqual(
    waiting().map((i) => i.workout.clientId),
    ['b', 'c'],
  );
});

test('says whether a finished workout is still here, and whether it was refused', async () => {
  queue(token, workout('a'));
  assert.equal(isWaiting(token, 'a'), 'waiting');
  assert.equal(isWaiting(tokenFor('8'), 'a'), false);
  await flush(token, failWith(400));
  assert.equal(isWaiting(token, 'a'), 'refused');
  drop(token);
  assert.equal(isWaiting(token, 'a'), false);
});

// An exercise deleted while the workout waited: the member reopens it to fix, rather than lose it all
test('a refused workout reopens as its draft and leaves the outbox', async () => {
  queue(token, workout('a'), { clientId: 'a', name: 'Push' });
  queue(token, workout('b'), { clientId: 'b', name: 'Pull' });
  await flush(token, async (_, w) => {
    if (w.clientId === 'a')
      throw Object.assign(new Error('no longer in the library'), { status: 400 });
    throw new Error('no signal');
  });
  let saved = null;
  assert.equal(
    reopen(token, (d) => (saved = d)),
    true,
  );
  assert.deepEqual(saved, { clientId: 'a', name: 'Push' });
  assert.deepEqual(
    waiting().map((i) => i.workout.clientId),
    ['b'],
  );
  assert.equal(
    reopen(token, () => assert.fail('nothing left to reopen')),
    false,
  );
});

test("deleting an account forgets only that member's waiting workouts", () => {
  queue(token, workout('a'));
  queue(tokenFor('8'), workout('b'));
  forget(token);
  assert.deepEqual(
    waiting().map((i) => i.workout.clientId),
    ['b'],
  );
});

test('offline, a workout is queued for the saved member and waits for a real login', async () => {
  localStorage.setItem('user-id', '7');
  queue(null, workout('a'));
  let sent = false;
  await flush(null, async () => {
    sent = true;
  });
  assert.equal(sent, false);
  await flush(token, async () => {});
  assert.deepEqual(waiting(), []);
});

// Logged in offline mode (no token): waits beside the workouts, sent by the same flush
test('a food goes to addFood with its own clientId, and a refused one is kept apart', async () => {
  localStorage.setItem('user-id', '7');
  const oats = { date: '2026-12-11', meal: 'lunch', name: 'Oats', kcal: 300 };
  queueFood(null, oats);
  queueFood(null, { ...oats, name: 'Eggs' });
  queue(token, workout('w'));
  const [first, second] = waiting().map((i) => i.food?.clientId);
  assert.match(first, /^[0-9a-f-]{36}$/);
  assert.notEqual(first, second);
  const sent = [];
  await flush(
    token,
    async (_, w) => sent.push(w.clientId),
    async (_, f) => {
      if (f.name === 'Eggs') throw Object.assign(new Error('That day is full.'), { status: 400 });
      sent.push(f);
    },
  );
  assert.deepEqual(sent, [{ clientId: first, ...oats }, 'w']);
  assert.deepEqual(
    waiting().map((i) => [i.food.name, i.error]),
    [['Eggs', 'That day is full.']],
  );
  assert.equal(
    reopen(token, () => assert.fail('a food has no draft')),
    false,
  );
  drop(token, 'workout');
  assert.equal(waiting().length, 1, 'discarding workouts leaves a refused food');
  drop(token, 'food');
  assert.deepEqual(waiting(), []);
});

// The server counts workouts and foods apart: a workout it throttles mustn't hold up the foods
test('a 429 holds back only that kind: foods still send, and the workout waits its 30 s', async () => {
  localStorage.setItem('user-id', '7');
  queue(token, workout('w1'));
  queue(token, workout('w2'));
  queueFood(null, { date: '2026-12-11', meal: 'lunch', name: 'Oats', kcal: 300 });
  const tried = [];
  let busy = true;
  const send = async (_, w) => {
    tried.push(w.clientId);
    if (busy) throw Object.assign(new Error('Too many'), { status: 429 });
  };
  const sendFood = async (_, f) => tried.push(f.name);
  await flush(token, send, sendFood);
  assert.deepEqual(tried, ['w1', 'Oats'], 'w2 waits behind w1, the food goes');
  assert.deepEqual(
    waiting().map((i) => i.workout.clientId),
    ['w1', 'w2'],
  );

  // A flush from something else (another food logged) doesn't try the workouts again early
  mock.timers.tick(29_999);
  await flush(token, send, sendFood);
  assert.deepEqual(tried, ['w1', 'Oats']);

  busy = false;
  mock.timers.tick(1);
  await nextTask();
  assert.deepEqual(tried, ['w1', 'Oats', 'w1', 'w2'], 'the retry sends both, in order');
  assert.deepEqual(waiting(), []);
});

// Time passes while a food sends; a hold that runs out partway must not let w2 go before w1
test('a kind held at the start of a pass stays held to its end, so order is kept', async () => {
  localStorage.setItem('user-id', '7');
  queue(token, workout('w1'));
  const tried = [];
  let busy = true;
  const send = async (_, w) => {
    tried.push(w.clientId);
    if (busy) throw Object.assign(new Error('Too many'), { status: 429 });
  };
  const sendFood = async (_, f) => {
    tried.push(f.name);
    busy = false;
    mock.timers.tick(2); // the hold runs out (and the retry asks for another pass)
  };
  await flush(token, send, sendFood);
  queueFood(null, { date: '2026-12-11', meal: 'lunch', name: 'Oats', kcal: 300 });
  queue(token, workout('w2'));
  mock.timers.tick(29_999);
  await flush(token, send, sendFood);
  assert.deepEqual(tried, ['w1', 'Oats', 'w1', 'w2']);
  assert.deepEqual(waiting(), []);
});

test('signing out mid-pass sends nothing more with the old token', async () => {
  localStorage.setItem('user-id', '7');
  queue(token, workout('w1'));
  queueFood(null, { date: '2026-12-11', meal: 'lunch', name: 'Oats', kcal: 300 });
  const tried = [];
  await flush(
    token,
    async (_, w) => {
      tried.push(w.clientId);
      endSession();
      throw Object.assign(new Error('Too many'), { status: 429 });
    },
    async (_, f) => tried.push(f.name),
  );
  assert.deepEqual(tried, ['w1']);
});

test('a fresh login during a pass sends the rest with the new token', async () => {
  const fresh = `x.${btoa(JSON.stringify({ sub: '7', fresh: true }))}.y`;
  queue(token, workout('w1'));
  queue(token, workout('w2'));
  const sentWith = [];
  await flush(token, async (t, w) => {
    sentWith.push([w.clientId, t]);
    if (w.clientId === 'w1') flush(fresh);
  });
  assert.deepEqual(sentWith, [
    ['w1', token],
    ['w2', fresh],
  ]);
});

test('remembers who stayed logged in, for opening with no signal, and forgets them', () => {
  assert.equal(userIdOf(null), null);
  rememberUser(tokenFor('42'));
  assert.equal(userIdOf(null), '42');
  rememberUser(null);
  assert.equal(userIdOf(null), null);
});

test('onOutboxChange hears each change until it is stopped', () => {
  let heard = 0;
  const stop = onOutboxChange(() => (heard += 1));
  queue(token, workout('a'));
  forget(token);
  assert.equal(heard, 2);
  stop();
  queue(token, workout('b'));
  assert.equal(heard, 2);
});
