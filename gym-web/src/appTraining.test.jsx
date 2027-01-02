import { renderToStaticMarkup } from 'react-dom/server';
import { expect, test } from 'vitest';
import exercises from '../../exercises.json';
import { decide, merge } from './draftSync';
import { editDraft, newDraft } from './Draft';
import { goodWeeks, patterns, thisWeek } from './insights';
import lastWeek from './lastWeek';
import { change, trends } from './lifts';
import { byPart, changeText, fromCm, measurementCheck, toCm } from './measurements';
import { Body } from './musclemap';
import { MUSCLES, shade, weeklySets } from './muscles';
import { nextRoutine } from './nextRoutine';
import { isOneSided, ONE_SIDED_EXERCISES } from './oneSided';
import plates, { KIT } from './plates';
import { routineExercises } from './routineBody';
import { suggestFor } from './routineSuggestions';
import { DAYS, EQUIPMENT, GOALS, splitFor, standInsFor } from './splits';
import { duration, longestStreak, streak, workoutStats, volumeOf } from './week';
import warmups from './warmups';
import { toWorkout, withUnilateral, withWarmups } from './workout';

// The Swift and Kotlin apps have the ready-made plans, the exercises that can stand in for another, the
// one-sided ones and the body map, and work out the rest themselves: a copy of the data goes to each, and
// what this site makes of some examples to each app's tests. After changing any of it, write them again:
// npx vitest run src/appTraining.test.jsx -u
const list = (rows) => `[\n${rows.map((r) => JSON.stringify(r)).join(',\n')}\n]`;
const library = exercises.map((e, i) => ({ ...e, id: i + 1, mine: false }));
const idOf = (name) => library.find((e) => e.name === name).id;

// The polygons a muscle has on each figure, found by drawing the map with only that one trained
function shapes(front, muscle) {
  const page = new DOMParser().parseFromString(
    renderToStaticMarkup(<Body shades={muscle ? { [muscle]: 1 } : {}} />),
    'text/html',
  );
  const figure = page.querySelectorAll('svg > g')[front ? 0 : 1];
  const drawn = muscle
    ? [...figure.querySelectorAll('.muscle-heat')].filter((p) => p.style.cssText.includes('100%'))
    : [...figure.children].filter((p) => p.tagName.toLowerCase() === 'polygon');
  return drawn.map((p) => p.getAttribute('points').split(/[ ,]/).map(Number));
}
const figure = (front) =>
  Object.fromEntries(MUSCLES.map((m) => [m, shapes(front, m)]).filter(([, s]) => s.length));

const splits = DAYS.flatMap(([, , fit]) => fit.map(([id]) => id)).filter(
  (id, i, all) => all.indexOf(id) === i,
);
const plans = splits.flatMap((split) =>
  EQUIPMENT.map(([kit]) => ({
    split,
    equipment: kit,
    routines: splitFor('muscle', split, library, kit === 'bodyweight').map((r) => ({
      name: r.name,
      exercises: r.exercises.map((e) => e.options.map((o) => o.name)),
    })),
  })),
);
const standIns = library
  .map((e) => [e.name, standInsFor(e, library).map((x) => x.name)])
  .filter(([, names]) => names.length);

const training = `{
"goals": ${list(GOALS.map(([id, name, main, other]) => ({ id, name, main, other })))},
"days": ${list(DAYS.map(([id, name, fit]) => ({ id, name, splits: fit.map(([split, label]) => ({ id: split, name: label })) })))},
"equipment": ${list(EQUIPMENT.map(([id, name]) => ({ id, name })))},
"plans": ${list(plans)},
"standIns": ${JSON.stringify(Object.fromEntries(standIns))},
"oneSided": ${JSON.stringify([...ONE_SIDED_EXERCISES])},
"muscles": ${JSON.stringify(MUSCLES)},
"figure": ${JSON.stringify(shapes(true))},
"front": ${JSON.stringify(figure(true))},
"back": ${JSON.stringify(figure(false))}
}
`;

const at = (min) => Date.UTC(2026, 11, 30, 9, min);
const set = (weight, reps, min, more) => ({
  weight,
  reps,
  rir: '',
  done: min != null,
  ...(min != null && { doneAt: at(min) }),
  ...more,
});
const exercise = (id, name, sets, more) => ({
  added: `00000000-0000-4000-8000-00000000000${id}`,
  id,
  name,
  equipment: 'barbell',
  previous: [],
  best: null,
  bestReps: null,
  sets,
  ...more,
});
// As one is stored, and sent to the member's other devices
const draft = {
  ...newDraft(),
  clientId: '00000000-0000-4000-8000-0000000000aa',
  name: 'Push day',
  startedAt: at(0),
  unit: 'lb',
  notes: ' Good ',
  bodyKg: 80,
  rest: { from: at(4), ends: at(5) },
  exercises: [
    exercise(
      1,
      'Barbell Bench Press - Medium Grip',
      [
        set('45', '10', 1, { type: 'warmup' }),
        set('176.4', '8', 4, { kg: 80, pr: true, rir: '2' }),
        set('', ''),
      ],
      {
        withNext: true,
        notes: 'Elbows in',
        plates: [45, 10, 10],
        targetReps: 8,
        targetKg: 80,
        targetRir: 2,
        best: 95.5,
        bestReps: null,
        next: { topKg: 77.5, up: true },
        previous: [{}, { weightKg: 77.5, reps: 8, rir: null, side: null, type: null }],
      },
    ),
    exercise(2, 'Dips - Triceps Version', [set('0', '12', 6)], { equipment: 'body only' }),
    exercise(
      3,
      'Side Lateral Raise',
      [set('20', '15', null, { side: 'L' }), set('20', '15', null, { side: 'R' })],
      { equipment: 'dumbbell', unilateral: true, from: 9 },
    ),
  ],
};
const ticks = (d) => d.exercises.map((e) => [e.id, e.sets.map((s) => (s.done ? s.reps : ''))]);
const theirs = structuredClone(draft);
theirs.exercises[0].sets[2] = set('176.4', '7', 9); // ticked there
theirs.exercises[1].sets.push(set('0', '9', 10)); // added there
theirs.exercises.push(exercise(4, 'Barbell Curl', [set('60', '10', 12)]));
const mine = structuredClone(draft);
mine.exercises[2].sets[0] = set('20', '14', 8, { side: 'L' });
const untouched = {
  ...draft,
  clientId: 'b',
  exercises: [exercise(5, 'Barbell Row', [set('', '')])],
};
const other = { ...theirs, clientId: 'c' };

const found = (x, more) => ({ theirs: x, finished: false, discarded: false, ...more });
const decisions = [
  ['nothing here or there', null, null, found(null)],
  ['only there', null, null, found(theirs)],
  ['only here', mine, null, found(null)],
  ['the same one', mine, draft, found(theirs)],
  ['finished there, nothing new here', draft, draft, found(null, { finished: true })],
  ['finished there, new ticks here', mine, draft, found(null, { finished: true })],
  ['another one in its place there', draft, draft, found(other)],
  ['two, none ticked here', untouched, null, found(other)],
  ['two, none ticked there', mine, null, found(untouched)],
  ['two, both ticked', mine, null, found(other)],
].map(([name, a, base, x]) => ({ name, mine: a, base, ...x, is: decide(a, base, x) }));

const saved = {
  id: 7,
  name: 'Legs',
  date: '2026-12-24T17:05:00Z',
  notes: null,
  durationSec: 3300,
  sets: 4,
  exercises: [
    {
      exerciseId: 1,
      name: 'Barbell Squat',
      equipment: 'barbell',
      supersetWithNext: false,
      notes: 'Deep',
      sets: [
        { weightKg: 61.235, reps: 8, rir: null, side: null, type: 'warmup', bodyWeightKg: null },
        { weightKg: 100, reps: 8, rir: 2, side: null, type: null, bodyWeightKg: null },
      ],
    },
    {
      exerciseId: 2,
      name: 'Pullups',
      equipment: 'body only',
      supersetWithNext: false,
      notes: null,
      sets: [
        { weightKg: 10, reps: 6, rir: null, side: null, type: null, bodyWeightKg: 80 },
        { weightKg: 0, reps: 9, rir: null, side: null, type: null, bodyWeightKg: 80 },
      ],
    },
  ],
};

const suggest = (name, ...names) => {
  const { day, suggestions } = suggestFor(names.map(idOf), library, name);
  return { name, has: names, day, is: suggestions.map((s) => [s.exercise.name, s.why]) };
};

// 16 weeks: more protein and food in every other one, with the squat going up faster in those
const lately = (more) => {
  let squat = 100;
  const lifts = [];
  const weeks = Array.from({ length: 16 }, (_, i) => {
    const good = i % 2 === 0;
    squat += good ? 2.5 : 0.5;
    lifts.push(i === 5 ? null : squat);
    return {
      week: `2026-w${i}`,
      foodDays: i < 2 ? 1 : good ? 6 : 4,
      workouts: i === 3 ? 0 : 3,
      avgKcal: good ? 2510.4 : 2204.6,
      avgProteinG: good ? 171.2 : 140.3,
      sets: good ? 42.5 : 35,
      ...(i === 15 && more),
    };
  });
  return {
    weeks,
    lifts: [
      { name: 'Barbell Curl', est1rmKg: lifts.map((kg, i) => (i > 13 ? 40 : null)) },
      { name: 'Barbell Squat', est1rmKg: lifts },
      { name: 'Deadlift', est1rmKg: lifts.map((kg, i) => (i === 15 ? 180 : null)) },
      { name: 'Row', est1rmKg: lifts.map((kg, i) => 80 - i) },
    ],
    profile: null,
  };
};
const eats = {
  ...{ goal: 'maintain', birthDate: '1990-05-17', sex: 'male', heightCm: 180, activity: 3 },
  ...{ weightKg: 82.5, kcalTarget: null, proteinTargetG: 160, carbsTargetG: null },
  fatTargetG: null,
};
const insights = [
  [lately(), 'kg'],
  [{ ...lately(), profile: eats }, 'lb'],
  [lately({ foodDays: 0, workouts: 0 }), 'kg'],
  [lately({ foodDays: 3, workouts: 0 }), 'kg'],
  [lately({ foodDays: 0, workouts: 1 }), 'kg'],
  [lately({ foodDays: 2, workouts: 2 }), 'kg'],
].map(([data, unit]) => ({
  data,
  unit,
  good: goodWeeks(data.weeks),
  thisWeek: thisWeek(data.weeks),
  patterns: patterns(data, unit),
  trends: trends(data.lifts, unit).map((l) => ({ ...l, change: change(l.points, unit) })),
}));
const tape = [
  { date: '2026-10-05', part: 'arm', cm: 36 },
  { date: '2026-10-05', part: 'waist', cm: 86 },
  { date: '2026-12-01', part: 'arm', cm: 36 },
  { date: '2026-12-29', part: 'waist', cm: 84.25 },
  { date: '2026-12-29', part: 'chest', cm: 102 },
];
const muscleSets = [
  { muscle: 'chest', sets: 19 },
  { muscle: 'neck', sets: 1.5 },
  { muscle: 'lats', sets: 91 },
  { muscle: 'quadriceps', sets: 47 },
];
const days = ['2026-12-28', '2026-12-22', '2026-12-15', '2026-12-01', '2026-11-24', '2026-11-20'];
const cases = {
  today: '2026-12-30',
  library: library.map(({ id, name, equipment, primaryMuscles, secondaryMuscles }) => ({
    id,
    name,
    equipment,
    primaryMuscles,
    secondaryMuscles,
  })),
  plans: [
    ['muscle', 'full-3', false],
    ['strength', 'ppl', true],
  ].map(([goal, split, bodyweight]) => ({
    goal,
    split,
    bodyweight,
    is: splitFor(goal, split, library, bodyweight).map((r) => ({
      name: r.name,
      exercises: routineExercises(r.exercises, 'kg'),
    })),
  })),
  oneSided: ['Dumbbell Lunges', 'Barbell Squat', 'My single-arm landmine press', 'Bulgarian'].map(
    (name) => [name, isOneSided(name)],
  ),
  suggestions: [
    suggest('Push day'),
    suggest('Upper A', 'Barbell Bench Press - Medium Grip'),
    suggest('Monday', 'Barbell Squat', 'Barbell Bench Press - Medium Grip'),
    suggest('Monday', 'Face Pull', 'Barbell Curl', 'Pullups', 'Dumbbell Bench Press'),
    suggest('Monday', 'Plank'),
    suggest('Leg day', 'Leg Press', 'Romanian Deadlift', 'Lying Leg Curls'),
  ],
  warmups: [
    [100, 'kg'],
    [40, 'kg'],
    [20, 'kg'],
    [225, 'lb'],
  ].map(([work, unit]) => ({ work, unit, is: warmups(work, KIT[unit].bars[0], KIT[unit].plates) })),
  plates: [
    [100, 15, 25],
    [100, 20, 15],
    [61, 20, 25],
    [142.5, 20, 20],
  ].map(([weight, bar, top]) => ({
    weight,
    bar,
    top,
    ...plates(
      weight,
      bar,
      KIT.kg.plates.filter((p) => p <= top),
    ),
  })),
  durations: [10, 60, 89, 3300, 3600, 9300].map((sec) => [sec, duration(sec)]),
  streak: {
    days,
    is: streak(new Set(days), new Date(2026, 11, 30)),
    next: streak(new Set(days), new Date(2027, 0, 13)),
    longest: longestStreak(new Set(days)),
  },
  week: lastWeek(
    [
      { date: '2026-12-30T08:00:00', sets: 10, durationSec: 3000 },
      { date: '2026-12-24T08:00:00', sets: 5 },
      { date: '2026-12-23T23:00:00', sets: 99, durationSec: 60 },
    ],
    new Date(2026, 11, 30, 12),
  ),
  insights,
  weekly: [7, 30].map((n) => ({
    days: n,
    is: weeklySets(muscleSets, n).map((m) => [m.muscle, m.sets, m.note]),
  })),
  muscleSets,
  tape: {
    list: tape,
    cm: byPart(tape).map((p) => [p.part, p.last.cm, changeText(p.first, p.last, 'cm')]),
    in: byPart(tape).map((p) => [
      p.part,
      fromCm(p.last.cm, 'in'),
      changeText(p.first, p.last, 'in'),
    ]),
    toCm: [33.1, 14].map((n) => [n, toCm(n, 'in')]),
    wrong: [
      ['9.9', 'cm'],
      ['300', 'cm'],
      ['4', 'in'],
      ['118.2', 'in'],
    ].map(([text, unit]) => [text, unit, measurementCheck(text, unit).error]),
  },
  shades: [0, 0.5, 5, 9.5, 10, 30].map((sets) => [sets, shade(sets)]),
  next: [['Push', 'Pull', 'Legs'], ['Push', 'Pull'], []].map((names) => {
    const next = nextRoutine(
      names.map((name) => ({ name, exercises: [{}] })),
      [
        { name: ' push ', date: '2026-12-28T08:00:00Z' },
        { name: 'Pull', date: '2026-12-26T08:00:00Z' },
        { name: 'Push', date: '2026-12-20T08:00:00Z' },
      ],
    );
    return { names, is: next?.routine.name ?? null, last: next?.last ?? null };
  }),
  draft: { body: draft, sent: toWorkout(draft, 'lb') },
  merged: { mine, theirs, base: draft, is: ticks(merge(mine, theirs, draft)) },
  decisions,
  edited: {
    workout: saved,
    minutes: editDraft(saved, 'lb').minutes,
    sent: toWorkout(editDraft(saved, 'lb'), 'lb'),
    volume: volumeOf(saved),
    stats: workoutStats(saved, volumeOf(saved), 'kg'),
  },
  warmed: withWarmups(draft.exercises[0], [{ weight: 45, reps: 10 }]).sets.map((s) => s.type ?? ''),
  sided: withUnilateral(draft.exercises[0], true).sets.map((s) => `${s.reps}${s.side}`),
};

test.each([
  [
    'swift',
    '../../Repnetic/Repnetic/training.json',
    '../../Repnetic/RepneticTests/training-cases.json',
  ],
  [
    'kotlin',
    '../../RepneticAndroid/app/src/main/res/raw/training.json',
    '../../RepneticAndroid/app/src/test/resources/training-cases.json',
  ],
])('the %s app has the training rules as they are here', async (app, copy, examples) => {
  await expect(training).toMatchFileSnapshot(copy);
  await expect(`${JSON.stringify(cases, null, 1)}\n`).toMatchFileSnapshot(examples);
});
