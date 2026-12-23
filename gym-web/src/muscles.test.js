import { test } from 'node:test';
import assert from 'node:assert/strict';
import { weeklySets } from './muscles.js';

test('each muscle is measured against 10 to 20 sets a week', () => {
  const rows = weeklySets([
    { muscle: 'chest', sets: 12 },
    { muscle: 'quadriceps', sets: 7.5 },
    { muscle: 'lats', sets: 24 },
  ]);
  const note = (m) => rows.find((r) => r.muscle === m).note;
  assert.equal(note('chest'), 'On target');
  assert.equal(note('quadriceps'), '2.5 to go', 'a secondary muscle counts half a set');
  assert.equal(note('lats'), 'Over 20');
  assert.deepEqual(
    rows.slice(0, 3).map((r) => r.muscle),
    ['lats', 'chest', 'quadriceps'],
    'most sets first',
  );
});

test('a big muscle shows even when skipped; a small one only once trained', () => {
  const rows = weeklySets([{ muscle: 'forearms', sets: 3 }]);
  assert.deepEqual(
    rows.find((r) => r.muscle === 'hamstrings'),
    { muscle: 'hamstrings', sets: 0, note: '10 to go' },
  );
  assert.ok(rows.some((r) => r.muscle === 'forearms'));
  assert.ok(!rows.some((r) => r.muscle === 'neck'));
});

test('a longer period is a week on average, to the nearest half set', () => {
  const rows = weeklySets([{ muscle: 'chest', sets: 50 }], 30);
  assert.deepEqual(rows[0], { muscle: 'chest', sets: 11.5, note: 'On target' });
});
