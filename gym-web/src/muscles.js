// The 17 muscle names the API accepts; keep in step with MUSCLES in gym-api/src/exercises.rs
export const MUSCLES = [
  'abdominals',
  'abductors',
  'adductors',
  'biceps',
  'calves',
  'chest',
  'forearms',
  'glutes',
  'hamstrings',
  'lats',
  'lower back',
  'middle back',
  'neck',
  'quadriceps',
  'shoulders',
  'traps',
  'triceps',
];

// Hard sets per muscle a week that most lifters grow best on: a common guide, not a rule
export const WEEKLY_TARGET = { low: 10, high: 20 };

// The muscles every program trains, shown even at 0 sets so a skipped one stands out.
// Small ones (neck, forearms...) show only once trained, or every list would nag about them
const MAJOR = [
  'chest',
  'lats',
  'middle back',
  'shoulders',
  'biceps',
  'triceps',
  'quadriceps',
  'hamstrings',
  'glutes',
  'calves',
  'abdominals',
];

// /me/muscles?days=7 ([{ muscle, sets }]) against WEEKLY_TARGET: [{ muscle, sets, note }], most sets first
export function weeklySets(rows) {
  const sets = new Map(MAJOR.map((m) => [m, 0]));
  for (const r of rows) sets.set(r.muscle, r.sets);
  const { low, high } = WEEKLY_TARGET;
  return [...sets]
    .map(([muscle, n]) => ({
      muscle,
      sets: n,
      note: n < low ? `${low - n} to go` : n > high ? `Over ${high}` : 'On target',
    }))
    .sort((a, b) => b.sets - a.sets || a.muscle.localeCompare(b.muscle));
}

// Sets in a period -> how strongly the body map fills the muscle in. `full` sets or more is the
// reddest: 40 in a month, which is about 10 in a week
export const shade = (sets, full = 40) =>
  sets >= full ? 1 : sets >= full / 2 ? 0.7 : sets > 0 ? 0.4 : 0;
