import assert from 'node:assert/strict';
import { test } from 'node:test';
import targets, { age } from './targets.js';

const member = {
  goal: 'maintain',
  birthDate: '1996-11-17',
  sex: 'male',
  heightCm: 180,
  weightKg: 80,
  activity: 3,
};
const today = new Date(2026, 10, 17); // 17 Nov 2026

test('age counts whole years, and the birthday itself counts', () => {
  assert.equal(age('1996-11-17', today), 30);
  assert.equal(age('1996-11-18', today), 29);
});

test('works out calories and macros from the profile', () => {
  // resting = 800 + 1125 - 150 + 5 = 1780; x 1.55 = 2759 -> 2760
  assert.deepEqual(targets(member, today), { kcal: 2760, proteinG: 160, carbsG: 357, fatG: 77 });
});

test('the goal moves the calories', () => {
  assert.equal(targets({ ...member, goal: 'lose' }, today).kcal, 2260);
  assert.equal(targets({ ...member, goal: 'bulk' }, today).kcal, 3260);
});

test("the member's own target wins, even with nothing else filled in", () => {
  assert.equal(targets({ ...member, kcalTarget: 2000 }, today).kcal, 2000);
  assert.deepEqual(targets({ kcalTarget: 2000 }, today), {
    kcal: 2000,
    proteinG: 150,
    carbsG: 224,
    fatG: 56,
  });
});

test('not enough to go on gives null', () => {
  assert.equal(targets({ ...member, weightKg: null }, today), null);
});

test("the member's own macros decide the calories, over the estimate and their own calorie number", () => {
  const own = {
    ...member,
    kcalTarget: 3000,
    proteinTargetG: 180,
    carbsTargetG: 250,
    fatTargetG: 70,
  };
  // 4 × 180 + 4 × 250 + 9 × 70
  assert.deepEqual(targets(own, today), { kcal: 2350, proteinG: 180, carbsG: 250, fatG: 70 });
  const someOnly = { ...member, kcalTarget: 3000, proteinTargetG: 180, carbsTargetG: null };
  assert.equal(targets(someOnly, today).kcal, 3000, 'one or two are not used: it takes all three');
});

test('an estimate never goes under the minimum, and says what it was raised from', () => {
  const small = { goal: 'lose', sex: 'female', activity: 1 };
  const woman = { ...small, birthDate: '1996-11-17', heightCm: 160, weightKg: 55 };
  const older = { ...small, birthDate: '1966-11-17', heightCm: 152, weightKg: 48 };
  assert.equal(targets(woman, today).kcal, 1200);
  assert.deepEqual(targets(woman, today).raised, { from: 990, min: 1200 });
  assert.equal(
    targets(older, today).kcal,
    1200,
    'was 660, less than anyone may type in themselves',
  );
  assert.equal(targets({ ...woman, sex: 'male' }, today).kcal, 1500);
  assert.equal(targets({ ...woman, sex: null }, today).kcal, 1500, 'sex not given: the higher one');
  assert.equal(targets({ ...member, goal: 'lose' }, today).raised, undefined, 'already above it');
});

test('no calories come off for anyone under 18', () => {
  const teen = {
    goal: 'lose',
    sex: 'female',
    birthDate: '2010-11-17',
    heightCm: 160,
    weightKg: 50,
    activity: 1,
  };
  assert.equal(targets(teen, today).kcal, targets({ ...teen, goal: 'maintain' }, today).kcal);
  assert.deepEqual(targets(teen, today).raised, { from: 1010, under18: true });
  assert.equal(targets({ ...teen, birthDate: '2008-11-17' }, today).raised.under18, undefined);
  assert.equal(targets({ ...teen, goal: 'bulk' }, today).raised, undefined);
});

test('a number the member typed in is left as it is', () => {
  const own = { goal: 'lose', sex: 'female', kcalTarget: 900 };
  assert.equal(targets(own, today).kcal, 900);
  assert.equal(targets(own, today).raised, undefined);
});

test('protein and fat never come to more than the calories', () => {
  const heavy = { ...member, goal: 'lose', heightCm: 160, weightKg: 200, activity: 1, sex: 'male' };
  const t = targets({ ...heavy, kcalTarget: 1500 }, today);
  assert.ok(t.proteinG * 4 + t.carbsG * 4 + t.fatG * 9 <= 1505, JSON.stringify(t));
});
