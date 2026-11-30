import { test } from 'node:test';
import assert from 'node:assert/strict';
import fakeStorage from './fakeStorage.js';
import {
  bodyWeightCheck,
  fromKg,
  saveWeightUnit,
  setKg,
  toKg,
  weightField,
  weightUnit,
} from './units.js';

test('a weight typed in lb comes back as the same lb', () => {
  for (const lb of [45, 135, 137.5, 225, 2.5]) assert.equal(fromKg(toKg(lb, 'lb'), 'lb'), lb);
  assert.equal(toKg(100, 'lb'), 45.359);
});

test('kg pass straight through, shown to 0.01', () => {
  assert.equal(toKg(62.5, 'kg'), 62.5);
  assert.equal(fromKg(62.5, 'kg'), 62.5);
  assert.equal(fromKg(61.235, 'kg'), 61.24, 'a set logged in lb');
});

test('an untouched weight keeps its exact kg, a changed one is converted', () => {
  assert.equal(setKg({ weight: '176.4', kg: 80 }, 'lb'), 80, 'viewed in lb, not changed');
  assert.equal(setKg({ weight: '61.24', kg: 61.235 }, 'kg'), 61.235, 'lb set viewed in kg');
  assert.equal(setKg({ weight: '180', kg: 80 }, 'lb'), 81.647, 'changed');
  assert.equal(setKg({ weight: '82.5' }, 'kg'), 82.5, 'typed, no kg');
});

test('a weight from the API goes back exactly while it is left alone', () => {
  assert.deepEqual(weightField(80, 'lb'), { weight: '176.4', kg: 80 });
  assert.equal(setKg(weightField(80, 'lb'), 'lb'), 80);
  assert.equal(setKg({ ...weightField(80, 'lb'), weight: '180' }, 'lb'), 81.647);
  assert.deepEqual(weightField(null, 'kg'), { weight: '', kg: null });
});

test('the unit picked on the Account screen is the one weights show in', () => {
  fakeStorage();
  assert.equal(weightUnit(), 'kg', 'kg until the member picks lb');
  saveWeightUnit('lb');
  assert.equal(weightUnit(), 'lb');
  saveWeightUnit('kg');
  assert.equal(weightUnit(), 'kg');
});

test("a body weight outside the API's 20 to 500 kg is an error, in lb at the lb it rounds to", () => {
  assert.equal(bodyWeightCheck('', 'kg').error, '');
  assert.equal(bodyWeightCheck('20', 'kg').error, '');
  assert.equal(bodyWeightCheck('19.9', 'kg').error, 'Weight must be 20 to 500 kg.');
  assert.equal(bodyWeightCheck('500.1', 'kg').error, 'Weight must be 20 to 500 kg.');
  // 44.1 lb is 20.003 kg and 1102.3 lb 499.996 kg; one more step either way is out
  assert.equal(bodyWeightCheck('44.1', 'lb').error, '');
  assert.equal(bodyWeightCheck('1102.3', 'lb').error, '');
  assert.equal(bodyWeightCheck('44', 'lb').error, 'Weight must be 44.1 to 1,102.3 lb.');
  assert.equal(bodyWeightCheck('1102.4', 'lb').error, 'Weight must be 44.1 to 1,102.3 lb.');
});
