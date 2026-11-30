import { test } from 'node:test';
import assert from 'node:assert/strict';
import { decimal, digits, rangeCheck } from './numberInput.js';

// What the box would hold after typing `value` into a box with this onChange, or null when refused
const typed = (onChange, value) => {
  let kept = null;
  onChange((v) => (kept = v))({ target: { value } });
  return kept;
};

test('takes a comma from a European keypad as a decimal point', () => {
  assert.equal(typed(decimal, '62,5'), '62.5');
  assert.equal(typed(decimal, '62.5'), '62.5');
  assert.equal(typed(decimal, ''), '');
  assert.equal(typed(decimal, '62.5.1'), null, 'two decimal marks');
  assert.equal(typed(decimal, '6,2,5'), null, 'two commas');
  assert.equal(typed(decimal, '-5'), null, 'a minus sign');
});

test('a decimal starts with a digit, so the box never holds a lone point', () => {
  assert.equal(typed(decimal, '.'), null);
  assert.equal(typed(decimal, ','), null);
  assert.equal(typed(decimal, '.5'), null);
  assert.equal(typed(decimal, '0.5'), '0.5');
  assert.equal(typed(decimal, '12.'), '12.', 'on the way to 12.5');
  assert.equal(typed(decimal, '2,'), '2.');
});

test('a whole number takes digits only', () => {
  assert.equal(typed(digits, '120'), '120');
  assert.equal(typed(digits, ''), '');
  assert.equal(typed(digits, '1.5'), null);
  assert.equal(typed(digits, '-1'), null);
  assert.equal(typed(digits, '1e3'), null);
});

test('a range error only for a number outside min to max; too small waits, as it may be on its way up', () => {
  const height = (text) => rangeCheck(text, 50, 272, 'Out');
  assert.deepEqual(height(''), { error: '' });
  assert.deepEqual(height('50'), { error: '' });
  assert.deepEqual(height('272'), { error: '' });
  assert.deepEqual(height('49.9'), { error: 'Out', wait: true });
  assert.deepEqual(height('273'), { error: 'Out', wait: false });
});
