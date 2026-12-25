import assert from 'node:assert/strict';
import { test } from 'node:test';
import { groupsOf, moveExercise, supersetIds, withoutExercise } from './supersets.js';

const list = (...links) => links.map((withNext, i) => ({ name: 'ABCDE'[i], withNext }));
const names = (l) => l.map((e) => `${e.name}${e.withNext ? '+' : ''}`).join(' ');

test('linked exercises share a superset number', () => {
  assert.deepEqual(supersetIds(list(true, false, false)), [0, 0, 2]);
  assert.deepEqual(supersetIds(list(true, true, false, true, false)), [0, 0, 0, 3, 3]);
  assert.deepEqual(supersetIds(list(false, false)), [0, 1]);
  assert.deepEqual(supersetIds([]), []);
});

test('the list splits into its supersets, an exercise on its own being one of its own', () => {
  assert.deepEqual(groupsOf(list(false, true, true, false, false)).map(names), [
    'A',
    'B+ C+ D',
    'E',
  ]);
  assert.deepEqual(groupsOf([]), []);
});

test('removing an exercise keeps the rest of its superset together', () => {
  assert.equal(names(withoutExercise(list(true, true, false), 1)), 'A+ C');
  assert.equal(names(withoutExercise(list(true, false, false), 1)), 'A C');
  assert.equal(names(withoutExercise(list(true, false, false), 0)), 'B C');
  assert.equal(names(withoutExercise(list(false, true, false), 2)), 'A B');
});

test('moving an exercise keeps every superset whole', () => {
  const plain = list(false, false, false);
  assert.equal(names(moveExercise(plain, 0, 1)), 'B A C');
  assert.equal(names(moveExercise(plain, 2, -1)), 'A C B');
  // A+B then C: C goes over both, A and B swap inside, and either one leaving takes the other along
  const superset = list(true, false, false);
  assert.equal(names(moveExercise(superset, 2, -1)), 'C A+ B');
  assert.equal(names(moveExercise(superset, 0, 1)), 'B+ A C');
  assert.equal(names(moveExercise(superset, 1, 1)), 'C A+ B');
  // Two supersets change places
  assert.equal(names(moveExercise(list(true, false, true, false, false), 1, 1)), 'C+ D A+ B E');
});
