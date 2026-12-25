import { test } from 'node:test';
import assert from 'node:assert/strict';
import { everyText, weighInStatus, weightOn } from './weighIn.js';

const today = '2026-11-30';

test('a weigh-in is due once its interval has passed since the last one, or later', () => {
  assert.deepEqual(weighInStatus('2026-11-30', 3, today), { due: false, next: '2026-12-03' });
  assert.deepEqual(weighInStatus('2026-11-28', 3, today), { due: false, next: '2026-12-01' });
  assert.deepEqual(weighInStatus('2026-11-27', 3, today), { due: true }, 'exactly 3 days on');
  assert.deepEqual(weighInStatus('2026-11-20', 3, today), { due: true }, 'overdue');
  assert.deepEqual(weighInStatus('2026-11-29', 1, today), { due: true }, 'every day');
  assert.deepEqual(weighInStatus('2026-11-30', 1, today), { due: false, next: '2026-12-01' });
});

test('with no weigh-in yet there is nothing to count from', () => {
  assert.equal(weighInStatus(undefined, 3, today), null);
});

test('the choices read as words', () => {
  assert.deepEqual([1, 2, 7].map(everyText), ['Every day', 'Every 2 days', 'Once a week']);
});

test('the weight on a day is the last weigh-in on or before it', () => {
  const weights = [
    { date: '2026-06-01', kg: 90 },
    { date: '2026-11-29', kg: 80 },
  ];
  assert.equal(weightOn(weights, '2026-05-31'), undefined);
  assert.equal(weightOn(weights, '2026-06-01'), 90);
  assert.equal(weightOn(weights, '2026-11-28'), 90);
  assert.equal(weightOn(weights, today), 80);
});
