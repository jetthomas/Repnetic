import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  addDays,
  duration,
  longestStreak,
  monthDays,
  shortDate,
  streak,
  weekDays,
  workoutDays,
  workoutStats,
} from './week.js';

test('a workout under half a minute says so instead of "0 min"', () => {
  assert.equal(duration(20), 'under 1 min');
  assert.equal(duration(30), '1 min');
  assert.equal(duration(3570), '1 h'); // 59.5 min rounds up
  assert.equal(duration(3720), '1 h 2 min');
});

// When a workout at 6 pm on day `d` of November 2026 started, as /me/workout-days sends it
const at = (d) => new Date(2026, 10, d, 18).toISOString();
const today = new Date(2026, 10, 18, 9); // Wednesday 18 November, 9 am

test('the week runs Monday to Sunday', () => {
  assert.deepEqual(
    weekDays(today).map((d) => d.getDate()),
    [16, 17, 18, 19, 20, 21, 22],
  );
  // A Sunday belongs to the week that started the Monday before
  assert.equal(weekDays(new Date(2026, 10, 22))[0].getDate(), 16);
});

// The weeks before today's: 9 to 15 November, 2 to 8, then 26 October to 1 November
test('counts the weeks in a row with a workout, up to this one', () => {
  assert.equal(streak(workoutDays([at(17), at(11), at(3)]), today), 3);
});

test('this week with nothing logged yet does not break the run', () => {
  assert.equal(streak(workoutDays([at(11), at(4)]), today), 2);
});

test('a week with no workout ends the run', () => {
  assert.equal(streak(workoutDays([at(17), at(3)]), today), 1);
  assert.equal(streak(workoutDays([]), today), 0);
});

test('several workouts in one week count once, and rest days in it break nothing', () => {
  assert.equal(streak(workoutDays([at(16), at(18), at(9)]), today), 2);
});

test('the run carries across months and daylight saving', () => {
  // Sydney's clocks went forward on Sunday 4 October 2026, the last day of a week
  const october = (d) => new Date(2026, 9, d, 18).toISOString();
  assert.equal(
    streak(workoutDays([october(13), october(6), october(4)]), new Date(2026, 9, 14, 9)),
    3,
  );
});

test('days move across months and daylight saving', () => {
  assert.equal(addDays('2026-11-30', 1), '2026-12-01');
  assert.equal(addDays('2026-11-19', -29), '2026-10-21');
  // Sydney's clocks went forward on 4 October 2026
  assert.equal(addDays('2026-10-03', 2), '2026-10-05');
});

test('a date shows its year once it is far off, not because a new year has begun', () => {
  const away = (days) => new Date(Date.now() + days * 24 * 60 * 60_000);
  for (const days of [0, -200, 200]) assert.doesNotMatch(shortDate(away(days)), /\d{4}/);
  for (const days of [-310, 310])
    assert.match(shortDate(away(days)), new RegExp(away(days).getFullYear()));
  assert.match(shortDate('2020-03-01T12:00:00'), /2020/);
});

test('the longest run of weeks with a workout, wherever it was', () => {
  // Weeks of 2, 9 and 16 March, then a gap, then two in June
  const days = ['2026-03-08', '2026-03-09', '2026-03-10', '2026-03-22', '2026-06-01', '2026-06-08'];
  assert.equal(longestStreak(new Set(days)), 3);
  assert.equal(longestStreak(new Set()), 0);
});

test('a month is laid out Monday first, padded to whole weeks', () => {
  // 1 November 2026 is a Sunday: six gaps, 30 days, then six more to finish the last week
  const november = monthDays(new Date(2026, 10, 18));
  assert.equal(november.length, 42);
  assert.deepEqual(
    november.slice(0, 7).map((d) => d?.getDate() ?? null),
    [null, null, null, null, null, null, 1],
  );
  assert.equal(november[35].getDate(), 30);
  assert.equal(november[36], null);
  // February 2027 starts on a Monday and has 28 days: exactly four weeks, no gaps
  const february = monthDays(new Date(2027, 1, 1));
  assert.equal(february.length, 28);
  assert.equal(february[0].getDate(), 1);
  assert.equal(february.at(-1).getDate(), 28);
});

test("a workout's stats: its length, sets and volume in the member's unit", () => {
  assert.deepEqual(workoutStats({ durationSec: 3720, sets: 18 }, 4250, 'kg'), [
    ['Duration', '1 h 2 min'],
    ['Sets', 18],
    ['Volume', `${(4250).toLocaleString()} kg`],
  ]);
  // No length saved (an import) shows a dash; 100 kg is 220.5 lb, rounded to a whole number
  assert.deepEqual(workoutStats({ durationSec: null, sets: 3 }, 100, 'lb'), [
    ['Duration', '–'],
    ['Sets', 3],
    ['Volume', '221 lb'],
  ]);
});
