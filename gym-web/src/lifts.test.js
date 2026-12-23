import { test } from 'node:test';
import assert from 'node:assert/strict';
import { change, trends } from './lifts.js';

const weeks = (...last) => [...Array(16 - last.length).fill(null), ...last];

test('trends: the last 12 weeks, only those with a weight, and only lifts done in 2 of them', () => {
  const lifts = [
    // 200 kg was 13 weeks ago; 0 is a pull-up with no weight saved
    {
      name: 'Bench',
      est1rmKg: [null, null, null, 200, 90.4, ...Array(8).fill(null), 0, 95.6, null],
    },
    { name: 'Once', est1rmKg: weeks(50, null) },
  ];
  const [bench, ...rest] = trends(lifts, 'kg');
  assert.deepEqual(rest, []);
  assert.deepEqual(bench.points, [
    { i: 0, value: 90 },
    { i: 10, value: 96 },
  ]);
  assert.equal(change(bench.points, 'kg'), 'Up 6 kg');
  assert.equal(change(trends(lifts, 'lb')[0].points, 'lb'), 'Up 12 lb');
});

test('change: down, and none', () => {
  const of = (a, b) => change([{ value: a }, { value: b }], 'kg');
  assert.equal(of(60, 57), 'Down 3 kg');
  assert.equal(of(60, 60), 'No change');
});
