import { test } from 'node:test';
import assert from 'node:assert/strict';
import fakeStorage from './fakeStorage.js';
import { amounts, fromMl, saveWaterGoal, toMl, waterGoal, waterText, waterUnit } from './water.js';

fakeStorage();

test('the goal is 2,000 ml until one is saved', () => {
  assert.equal(waterGoal(), 2000);
  saveWaterGoal(3000);
  assert.equal(waterGoal(), 3000);
});

test('lb members see US fl oz; the amounts are kept in ml', () => {
  assert.equal(waterUnit('lb'), 'oz');
  assert.equal(waterUnit('kg'), 'ml');
  assert.deepEqual(amounts('oz'), [237, 473]);
  assert.deepEqual(amounts('ml'), [250, 500]);
  assert.equal(fromMl(473, 'oz'), 16);
  assert.equal(fromMl(237, 'oz'), 8);
  assert.equal(toMl(16, 'oz'), 473);
  assert.equal(toMl(330, 'ml'), 330);
  assert.equal(waterText(2000, 'oz'), '68 oz');
  assert.equal(waterText(2000, 'ml'), '2,000 ml');
});
