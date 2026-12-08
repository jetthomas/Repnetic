import { test } from 'node:test';
import assert from 'node:assert/strict';
import { byPart, changeText, fromCm, lengthUnit, measurementCheck, toCm } from './measurements.js';

test('lb members see inches; measurements are kept in cm', () => {
  assert.equal(lengthUnit('lb'), 'in');
  assert.equal(lengthUnit('kg'), 'cm');
  assert.equal(toCm(32.5, 'in'), 82.55);
  assert.equal(fromCm(82.55, 'in'), 32.5);
  assert.equal(fromCm(82.25, 'cm'), 82.25, 'cm shows as typed');
  assert.equal(toCm(82.25, 'cm'), 82.25);
});

test('the range is 10 to 300 cm, rounded inwards in inches so the API always takes it', () => {
  assert.deepEqual(measurementCheck('', 'cm'), { error: '' });
  assert.deepEqual(measurementCheck('300', 'cm'), { error: '' });
  assert.equal(measurementCheck('300.1', 'cm').error, 'A measurement must be 10 to 300 cm.');
  // 10 cm is 3.94 in: 3.9 in would be 9.91 cm, so 4 is the least
  assert.equal(measurementCheck('3.9', 'in').error, 'A measurement must be 4 to 118.1 in.');
  assert.ok(toCm(4, 'in') >= 10 && toCm(118.1, 'in') <= 300);
  assert.equal(measurementCheck('3', 'in').wait, true, 'under the least may still be typing');
});

test("each measured part's first and latest, in the card's order", () => {
  const m = (date, part, cm) => ({ date, part, cm });
  const list = [
    m('2026-11-01', 'waist', 84),
    m('2026-11-01', 'arm', 37),
    m('2026-12-01', 'waist', 82),
  ];
  assert.deepEqual(byPart(list), [
    { part: 'waist', name: 'Waist', first: list[0], last: list[2] },
    { part: 'arm', name: 'Arm', first: list[1], last: list[1] },
  ]);
  assert.deepEqual(byPart([]), []);
});

test('the change since the first, to 0.1 in the shown unit', () => {
  const cm = (n) => ({ cm: n });
  assert.equal(changeText(cm(84), cm(82.5), 'cm'), 'Down 1.5 cm');
  assert.equal(changeText(cm(37), cm(37.2), 'cm'), 'Up 0.2 cm');
  assert.equal(changeText(cm(80), cm(80), 'cm'), 'No change');
  assert.equal(changeText(cm(84), cm(81.46), 'in'), 'Down 1 in');
});
