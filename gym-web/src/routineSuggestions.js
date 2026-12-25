// Exercises to suggest for a routine being built, from its name and what's already in it. The name says
// what kind of day it is ("Upper A", "Pull day"), or else its exercises do: push, pull, legs, upper
// body, or full body. Each kind of day has its usual parts, and the ones still missing are suggested:
// a bench press on its own leaves a push day's upper chest, shoulders and triceps. Each part suggests
// its classic exercise, named as the library names it (exercises.json); a library without those gets
// the closest fit instead
import { keyOf, t } from './text.js';

const works = (e, ...muscles) => muscles.some((m) => e.primaryMuscles.includes(m));
const named = (e, pattern) => pattern.test(e.name);

const DAYS = [
  {
    day: 'push',
    muscles: ['chest', 'shoulders', 'triceps'],
    parts: [
      {
        why: 'Chest press',
        fits: (e) =>
          works(e, 'chest') && named(e, /press|push-?up/i) && !named(e, /incline|decline/i),
        classics: ['Barbell Bench Press - Medium Grip', 'Dumbbell Bench Press'],
      },
      {
        why: 'Upper chest',
        fits: (e) => works(e, 'chest') && named(e, /incline/i),
        classics: ['Barbell Incline Bench Press - Medium Grip', 'Incline Dumbbell Press'],
      },
      {
        why: 'Shoulder press',
        fits: (e) => works(e, 'shoulders') && named(e, /press/i),
        classics: ['Dumbbell Shoulder Press', 'Standing Military Press'],
      },
      {
        why: 'Triceps',
        fits: (e) => works(e, 'triceps'),
        classics: ['Triceps Pushdown', 'Dips - Triceps Version'],
      },
      {
        why: 'Side delts',
        fits: (e) => works(e, 'shoulders') && named(e, /lateral raise/i),
        classics: ['Side Lateral Raise'],
      },
    ],
  },
  {
    day: 'pull',
    muscles: ['lats', 'middle back', 'biceps', 'traps'],
    parts: [
      {
        why: 'Vertical pull',
        fits: (e) => works(e, 'lats') && named(e, /pull-?up|chin-?up|pulldown/i),
        classics: ['Pullups', 'Wide-Grip Lat Pulldown'],
      },
      {
        why: 'Row',
        fits: (e) => works(e, 'lats', 'middle back') && named(e, /row/i),
        classics: ['Bent Over Barbell Row', 'Seated Cable Rows'],
      },
      {
        why: 'Biceps',
        fits: (e) => works(e, 'biceps'),
        classics: ['Barbell Curl', 'Hammer Curls'],
      },
      {
        why: 'Rear delts',
        fits: (e) => works(e, 'shoulders') && named(e, /face pull|rear|reverse fly/i),
        classics: ['Face Pull', 'Reverse Flyes'],
      },
    ],
  },
  {
    day: 'leg',
    muscles: ['quadriceps', 'hamstrings', 'glutes', 'calves', 'adductors', 'abductors'],
    parts: [
      {
        why: 'Squat',
        fits: (e) => works(e, 'quadriceps') && named(e, /squat|leg press/i),
        classics: ['Barbell Squat', 'Leg Press'],
      },
      {
        why: 'Hip hinge',
        fits: (e) =>
          works(e, 'hamstrings', 'glutes', 'lower back') &&
          named(e, /deadlift|good morning|hip thrust/i),
        classics: ['Romanian Deadlift', 'Barbell Hip Thrust'],
      },
      {
        why: 'Hamstring curl',
        fits: (e) => works(e, 'hamstrings') && named(e, /curl/i),
        classics: ['Lying Leg Curls'],
      },
      {
        why: 'Single leg',
        fits: (e) => works(e, 'quadriceps', 'glutes') && named(e, /lunge|split squat|step-?up/i),
        classics: ['Dumbbell Lunges'],
      },
      {
        why: 'Calves',
        fits: (e) => works(e, 'calves'),
        classics: ['Standing Calf Raises', 'Seated Calf Raise'],
      },
    ],
  },
];

// The combined days' parts, in the order to fill them: the big lifts first, then the smaller ones
const PART = new Map(DAYS.flatMap((d) => d.parts.map((p) => [p.why, p])));
const COMBOS = {
  upper: [
    'Chest press',
    'Row',
    'Shoulder press',
    'Vertical pull',
    'Triceps',
    'Biceps',
    'Upper chest',
    'Side delts',
    'Rear delts',
  ],
  'full body': [
    'Squat',
    'Chest press',
    'Row',
    'Hip hinge',
    'Shoulder press',
    'Vertical pull',
    'Single leg',
    'Biceps',
    'Triceps',
    'Calves',
  ],
};
const partsOf = (day) =>
  COMBOS[day]?.map((why) => PART.get(why)) ??
  DAYS.find((d) => d.day === (day === 'lower' ? 'leg' : day)).parts;

// The kind of day a routine's name says, if it says one: "Upper A", "Pull day", "Lower body", "Legs"
const NAMED = [
  ['full body', /full.?body/i],
  ['upper', /\bupper\b/i],
  ['lower', /\blower\b/i],
  ['push', /\bpush\b/i],
  ['pull', /\bpull\b/i],
  ['leg', /\blegs?\b/i],
];

// The kind of day an exercise belongs to: the one with a part it fits (face pulls work the shoulders,
// but they're a pull day's rear delts), else the one whose muscles it works; none for abs
const kindOf = (e) =>
  (DAYS.find((d) => d.parts.some((p) => p.fits(e))) ?? DAYS.find((d) => works(e, ...d.muscles)))
    ?.day;

// Two sides make a combined day when neither has more than twice the other's exercises: a bench press
// and a row are an upper body day, but three pull exercises and one push are still a pull day
const balanced = (a, b) => a > 0 && b > 0 && Math.max(a, b) <= 2 * Math.min(a, b);

function dayOf(name, inRoutine) {
  const named = NAMED.find(([, pattern]) => pattern.test(name));
  if (named) return named[0];
  const count = (day) => inRoutine.filter((e) => kindOf(e) === day).length;
  const [push, pull, leg] = [count('push'), count('pull'), count('leg')];
  if (balanced(leg, push + pull)) return 'full body';
  if (leg > push + pull) return 'leg';
  if (balanced(push, pull)) return 'upper';
  return push > pull ? 'push' : pull > 0 ? 'pull' : null;
}

// The classic for a part, else the fitting exercise with the shortest name.
// shortcut: shortest name stands in for "most common"; a popularity score in the library would rank better
function pickFor(part, library, byName, taken) {
  for (const name of part.classics) {
    const e = byName.get(name);
    if (e && !taken.has(e.id)) return e;
  }
  return (
    library
      .filter((e) => part.fits(e) && !taken.has(e.id))
      .sort((a, b) => a.name.length - b.name.length || a.name.localeCompare(b.name))[0] ?? null
  );
}

// `ids`: the exercises in the routine, in order; `library`: every exercise the member can use, as
// the API sends it; `name`: the routine's. Returns { day, suggestions: [{ exercise, why }] }: day is
// 'push', 'pull', 'leg', 'lower', 'upper' or 'full body', or null when there's nothing to go on, and
// at most `max` suggestions
export function suggestFor(ids, library, name = '', max = 4) {
  const byId = new Map(library.map((e) => [e.id, e]));
  const byName = new Map(library.map((e) => [e.name, e]));
  const inRoutine = ids.map((id) => byId.get(id)).filter(Boolean);
  const day = dayOf(name, inRoutine);
  if (!day) return { day: null, suggestions: [] };
  const parts = partsOf(day).filter((p) => !inRoutine.some((e) => p.fits(e)));
  const taken = new Set(ids);
  const suggestions = [];
  for (const part of parts) {
    if (suggestions.length === max) break;
    const exercise = pickFor(part, library, byName, taken);
    if (!exercise) continue;
    taken.add(exercise.id);
    suggestions.push({ exercise, why: t(`routineSuggestions.${keyOf(part.why)}`) });
  }
  return { day, suggestions };
}

// Every classic named above, for a test to check they're all in the library
export const CLASSICS = DAYS.flatMap((d) => d.parts.flatMap((p) => p.classics));
