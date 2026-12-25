import { keyOf, t } from './text.js';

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

// As the screens show them; the API's names are English in every language
export const muscleName = (muscle) => t(`muscles.${keyOf(muscle)}`);

// Every equipment value in the library, so editing a library exercise keeps its own
export const EQUIPMENT = [
  'bands',
  'barbell',
  'body only',
  'cable',
  'dumbbell',
  'e-z curl bar',
  'exercise ball',
  'foam roll',
  'kettlebells',
  'machine',
  'medicine ball',
  'other',
];
export const equipmentName = (equipment) => equipment && t(`equipment.${keyOf(equipment)}`);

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

// /me/muscles ([{ muscle, sets }] in the last `days`) as sets a week against WEEKLY_TARGET:
// [{ muscle, sets, note }], most sets first. Averages go to the nearest half set, as sets are counted
export function weeklySets(rows, days = 7) {
  const sets = new Map(MAJOR.map((m) => [m, 0]));
  for (const r of rows) sets.set(r.muscle, Math.round((r.sets * 14) / days) / 2);
  const { low, high } = WEEKLY_TARGET;
  return [...sets]
    .map(([muscle, n]) => ({
      muscle,
      sets: n,
      note:
        n < low
          ? t('muscles.toGo', { sets: low - n })
          : n > high
            ? t('muscles.over', { high })
            : t('muscles.onTarget'),
    }))
    .sort((a, b) => b.sets - a.sets || a.muscle.localeCompare(b.muscle));
}

// Sets in a week -> how strongly the body map fills the muscle in. The low end of WEEKLY_TARGET or
// more is the reddest
export const shade = (sets) =>
  sets >= WEEKLY_TARGET.low ? 1 : sets >= WEEKLY_TARGET.low / 2 ? 0.7 : sets > 0 ? 0.4 : 0;
