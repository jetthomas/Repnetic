// Exercises to suggest for a routine being built, from what's already in it. The muscles its exercises
// work say what kind of day it is (push, pull or legs); each kind of day has its usual parts, and the
// ones still missing are suggested: a bench press on its own leaves a push day's upper chest,
// shoulders and triceps. Each part suggests its classic exercise, named as the library names it
// (exercises.json); a library without those gets the closest fit instead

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
// the API sends it. Returns { day, suggestions: [{ exercise, why }] }: day is 'push', 'pull' or
// 'leg', or null for a mix of them (an upper body day), and at most `max` suggestions
export function suggestFor(ids, library, max = 4) {
  const byId = new Map(library.map((e) => [e.id, e]));
  const byName = new Map(library.map((e) => [e.name, e]));
  const inRoutine = ids.map((id) => byId.get(id)).filter(Boolean);
  // The kind of day with the most exercises; days tied with it too (a bench press and a row: upper)
  const counts = DAYS.map((d) => inRoutine.filter((e) => works(e, ...d.muscles)).length);
  const most = Math.max(...counts);
  if (most === 0) return { day: null, suggestions: [] };
  const days = DAYS.filter((_, i) => counts[i] === most);
  // Each day's missing parts, taking turns when there are two
  const missing = days.map((d) => d.parts.filter((p) => !inRoutine.some((e) => p.fits(e))));
  const parts = [];
  for (let i = 0; missing.some((m) => i < m.length); i++) {
    for (const m of missing) if (m[i]) parts.push(m[i]);
  }
  const taken = new Set(ids);
  const suggestions = [];
  for (const part of parts) {
    if (suggestions.length === max) break;
    const exercise = pickFor(part, library, byName, taken);
    if (!exercise) continue;
    taken.add(exercise.id);
    suggestions.push({ exercise, why: part.why });
  }
  return { day: days.length === 1 ? days[0].day : null, suggestions };
}

// Every classic named above, for a test to check they're all in the library
export const CLASSICS = DAYS.flatMap((d) => d.parts.flatMap((p) => p.classics));
