import assert from 'node:assert/strict';
import { test } from 'node:test';
import splitOwnList from './ownList.js';

const optedOut = [{ email: 'stop@gym.com' }];

test('takes out who unsubscribed, however the list is written', () => {
  for (const pasted of [
    'ana@gym.com, stop@gym.com',
    'ana@gym.com\nstop@gym.com\n',
    'Ana <Ana@Gym.com>; The Gym <STOP@gym.com>',
    "'ana@gym.com' 'stop@gym.com'",
    '"ana@gym.com"\t"stop@gym.com"',
    'Rang ana@gym.com. Also mailto:stop@gym.com.',
    '* ana@gym.com\n*stop@gym.com*',
  ])
    assert.deepEqual(splitOwnList(pasted, optedOut), {
      ok: ['ana@gym.com'],
      out: ['stop@gym.com'],
    });
});

test('an address twice is there once, and one like an unsubscribed one stays whole', () => {
  assert.deepEqual(
    splitOwnList("a@x.co a@x.co don't.stop@gym.com non-stop@gym.com stop@gym.com.au", optedOut).ok,
    ['a@x.co', "don't.stop@gym.com", 'non-stop@gym.com', 'stop@gym.com.au'],
  );
});

test('no addresses', () => {
  assert.deepEqual(splitOwnList('Northside Gym, 0400 000 000', optedOut), { ok: [], out: [] });
});
