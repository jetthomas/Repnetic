import { test } from 'node:test';
import assert from 'node:assert/strict';
import perDay, { lastDays, loginCharts, total } from './perDay.js';
import { addDays, dayKey } from './week.js';

test('fills missing days with 0 and keeps the order', () => {
  const rows = [
    { day: '2026-11-10', kind: 'login', n: 4 },
    { day: '2026-11-10', kind: 'workout', n: 9 },
  ];
  const out = perDay(rows, 'login', '2026-11-09', '2026-11-11');
  assert.deepEqual(
    out.map((d) => d.value),
    [0, 4, 0],
  );
});

test('one day, and a month boundary', () => {
  assert.equal(perDay([], 'login', '2026-11-19', '2026-11-19').length, 1);
  assert.equal(perDay([], 'login', '2026-10-30', '2026-11-02').length, 4);
});

test('the last n days end today and include it', () => {
  const today = dayKey(new Date());
  assert.deepEqual(lastDays(1), { from: today, to: today });
  assert.deepEqual(lastDays(30), { from: addDays(today, -29), to: today });
});

test("login charts count each kind over the range, and the totals add a chart's days", () => {
  const rows = [
    { day: '2026-11-10', kind: 'login', n: 4 },
    { day: '2026-11-11', kind: 'login', n: 2 },
    { day: '2026-11-11', kind: 'login_failed', n: 25 },
    { day: '2026-11-11', kind: 'deactivated', n: 1 },
  ];
  const [logins, failed] = loginCharts(rows, { from: '2026-11-10', to: '2026-11-12' });
  assert.deepEqual(
    logins.data.map((d) => d.value),
    [4, 2, 0],
  );
  assert.equal(total(logins.data), 6);
  assert.equal(total(failed.data), 25);
  assert.deepEqual([failed.tone, failed.alertAt], ['warn', 20]);
});
