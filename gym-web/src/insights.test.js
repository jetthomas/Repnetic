import { test } from 'node:test';
import assert from 'node:assert/strict';
import { goodWeeks, patterns, thisWeek } from './insights.js';

const none = { foodDays: 0, workouts: 0, avgKcal: null, avgProteinG: null, sets: 0 };
const week = (more) => ({
  foodDays: 5,
  workouts: 3,
  avgKcal: 2000,
  avgProteinG: 120,
  sets: 40,
  ...more,
});
// Sixteen weeks ending with this one: `rows` are the ones before it, and nothing before those
const data = (rows, more) => ({
  weeks: [...Array(15 - rows.length).fill(none), ...rows, none],
  lifts: [],
  profile: null,
  ...more,
});
// A lift's bests beside `rows`: 100 kg the week before them, then each week's change
const lift = (name, changes) => {
  let kg = 100;
  const best = [100, ...changes.map((c) => (kg += c))];
  return { name, est1rmKg: [...Array(15 - best.length).fill(null), ...best, null] };
};
// An own target of 140 g
const profile = { proteinTargetG: 140, carbsTargetG: 200, fatTargetG: 60 };
const high = week({ avgProteinG: 150 });
const low = week({ avgProteinG: 110 });

test('a week counts with 4 days of food and a workout, once it is over', () => {
  const { weeks } = data([
    week({ foodDays: 4, workouts: 1 }),
    week({ foodDays: 3 }),
    week({ workouts: 0 }),
  ]);
  assert.equal(goodWeeks(weeks), 1);
  weeks[15] = week();
  assert.equal(goodWeeks(weeks), 1, 'this week is still going');
});

test('this week says what it has and what it still needs', () => {
  const say = (foodDays, workouts) => thisWeek([{ ...none, foodDays, workouts }]);
  assert.equal(say(0, 0), 'This week counts once it has food on 4 days and a workout.');
  assert.equal(
    say(2, 1),
    'This week has food on 2 days and 1 workout. 2 more days of food and it counts.',
  );
  assert.equal(
    say(3, 0),
    'This week has food on 3 days. 1 more day of food and one workout and it counts.',
  );
  assert.equal(say(6, 0), 'This week has food on 6 days. One workout and it counts.');
  assert.equal(say(0, 2), 'This week has 2 workouts. 4 more days of food and it counts.');
  assert.equal(
    say(4, 1),
    'This week has enough food and a workout. It counts once the week is over.',
  );
});

test('a lift that rose faster in weeks at the protein target', () => {
  const d = data([high, low, high, low, high, low], {
    lifts: [lift('Bench press', [1, 0.2, 0.8, 0.2, 0.6, 0.2])],
    profile,
  });
  const [found, ...rest] = patterns(d, 'kg');
  assert.equal(
    found.title,
    'Bench press went up faster in weeks you averaged 140 g or more protein',
  );
  assert.deepEqual(
    found.rows.map((r) => [r.label, r.weeks, r.text]),
    [
      ['140 g or more', 3, '+0.8\u00a0kg'],
      ['Under 140 g', 3, '+0.2\u00a0kg'],
    ],
  );
  assert.deepEqual(rest, [], 'the sets were the same every week');
  assert.deepEqual(
    patterns(d, 'lb')[0].rows.map((r) => r.text),
    ['+1.8\u00a0lb', '+0.4\u00a0lb'],
  );
});

test('with no target, the protein splits at their middle week', () => {
  const [found] = patterns(
    data([high, low, high, low, high, low], {
      lifts: [lift('Squat', [2, 0, 2, 0, 2, 0])],
    }),
    'kg',
  );
  assert.equal(found.rows[0].label, '130 g or more');
  assert.equal(found.rows[1].text, '0.0\u00a0kg');
});

test('no lift pattern when the gap is small, the lift fell, or it went the other way', () => {
  const rows = [high, low, high, low, high, low];
  const found = (changes) =>
    patterns(data(rows, { lifts: [lift('Row', changes)], profile }), 'kg').length;
  assert.equal(found([0.4, 0.2, 0.4, 0.2, 0.4, 0.2]), 0, 'under 0.25 kg a week');
  assert.equal(found([-1, -3, -1, -3, -1, -3]), 0, 'only fell more slowly');
  assert.equal(found([0, 2, 0, 2, 0, 2]), 0, 'better with less');
  assert.equal(
    patterns(data([high, high, high, high, low, low], { lifts: [], profile }), 'kg').length,
    0,
  );
});

test('a week without the lift is skipped, and the change is shared over the gap', () => {
  const bench = lift('Bench press', [1, 0, 1, 0, 1, 0, 1, 0]);
  // Not benched in the third week: the fourth is measured from the second, over two weeks
  bench.est1rmKg[15 - 8 + 2] = null;
  const d = data([high, low, high, low, high, low, high, low], { lifts: [bench], profile });
  const [more, less] = patterns(d, 'kg')[0].rows;
  assert.deepEqual([more.weeks, more.value], [3, 1]);
  assert.deepEqual([less.weeks, less.value], [4, 0.125]);
});

test('more sets in weeks they ate more, or logged more days', () => {
  const ate = (avgKcal, sets, foodDays) => week({ avgKcal, sets, foodDays });
  const found = patterns(
    data([
      ate(2300, 52, 6),
      ate(2400, 53, 7),
      ate(2500, 51, 5),
      ate(1900, 41, 4),
      ate(2000, 40, 4),
      ate(2100, 42, 4),
    ]),
    'kg',
  );
  assert.deepEqual(
    found.map((f) => [f.title, ...f.rows.map((r) => `${r.label}: ${r.text}`)]),
    [
      [
        `You did more sets in weeks you averaged ${(2200).toLocaleString()} kcal or more`,
        `${(2200).toLocaleString()} or more: 52\u00a0sets`,
        `Under ${(2200).toLocaleString()}: 41\u00a0sets`,
      ],
      [
        'You trained more in weeks you logged food on 5 or more days',
        '5 days or more: 52\u00a0sets',
        '4 days: 41\u00a0sets',
      ],
    ],
  );
});

test('never says they trained more on less food, or on a tiny difference', () => {
  const rows = (more, less) => [
    ...Array(3).fill(week({ avgKcal: 2500, sets: more })),
    ...Array(3).fill(week({ avgKcal: 1900, sets: less })),
  ];
  assert.equal(patterns(data(rows(40, 60)), 'kg').length, 0);
  assert.equal(patterns(data(rows(42, 40)), 'kg').length, 0, '5% is not over 5%');
  assert.equal(patterns(data(rows(43, 40)), 'kg').length, 1);
});

test('only the 3 lifts done most are looked at, though Your lifts gets 5', () => {
  const none = lift('Flat', [0, 0, 0, 0, 0, 0]);
  const up = lift('Curl', [1, 0.2, 0.8, 0.2, 0.6, 0.2]);
  const rows = [high, low, high, low, high, low];
  const titles = (lifts) => patterns(data(rows, { lifts }), 'kg').map((p) => p.title);
  assert.match(titles([none, none, up])[0], /^Curl/);
  assert.doesNotMatch(titles([none, none, none, up]).join(), /Curl/);
});
