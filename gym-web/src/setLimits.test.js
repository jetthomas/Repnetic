import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validSet } from './setLimits.js';

test('a set the API would accept can be ticked', () => {
  assert.ok(validSet({ weight: '62.5', reps: '8' }, 'kg'));
  assert.ok(validSet({ weight: '0', reps: '12' }, 'kg'), 'bodyweight');
  assert.ok(validSet({ weight: '1000', reps: '1000' }, 'kg'), 'the limits themselves');
});

test('a set the API would refuse cannot', () => {
  for (const [weight, reps, why] of [
    ['', '8', 'no weight'],
    ['.', '8', 'just a dot is NaN'],
    ['6255', '8', 'typo over 1000 kg'],
    ['60', '', 'no reps'],
    ['60', '0', 'zero reps'],
    ['60', '5000', 'over 1000 reps'],
  ]) {
    assert.ok(!validSet({ weight, reps }, 'kg'), why);
  }
});

test("the cap is the API's 1000 kg in either unit", () => {
  assert.ok(validSet({ weight: '1000', reps: '5' }, 'kg'));
  assert.ok(!validSet({ weight: '1000.5', reps: '5' }, 'kg'));
  assert.ok(validSet({ weight: '1100', reps: '5' }, 'lb'), '499 kg');
  assert.ok(!validSet({ weight: '2300', reps: '5' }, 'lb'), '1043 kg');
});
