import { KG_PER_LB } from './units.js';

// Plus: the weight to try today. `next` is the API's word on last time's sets ({ topKg, up }, from
// GET /exercises/{id}/best; workouts.rs next_lift decides it, so only Plus gets it): one step up from
// the heaviest working set when `up`, else the same weight.
// Returns { kg, up }, or null with nothing to go on (no `next`, or no weight to add)
export function suggest(next, stepKg) {
  if (!next || !stepKg) return null;
  return {
    kg: next.up ? Math.round((next.topKg + stepKg) * 1000) / 1000 : next.topKg,
    up: next.up,
  };
}

const NO_WEIGHT = ['body only', 'bands', 'exercise ball', 'foam roll', 'medicine ball'];

// One step up, in kg: 2 kg for dumbbells and kettlebells, 2.5 kg for the rest, or 5 lb in lb.
// 0 for exercises without a weight to add (bodyweight, bands), which get no suggestion
export function stepKg(equipment, unit) {
  if (NO_WEIGHT.includes(equipment)) return 0;
  if (unit === 'lb') return 5 * KG_PER_LB;
  return ['dumbbell', 'kettlebells'].includes(equipment) ? 2 : 2.5;
}

// The estimated one-rep max of a set (Epley), the same as the API's for PRs and progress charts
export const e1rm = (kg, reps) => kg * (1 + reps / 30);

// Whether a set ({ kg, reps }) is a PR: it beats the best before this workout and `others`, the
// working sets ticked in it so far. A loaded set is judged on its estimated one-rep max. One with no
// weight (a pull-up, a dip) is judged on its reps, since its one-rep max is always 0. `best` and
// `bestReps` come from /exercises/{id}/best; null = nothing to beat yet, so a first time is no PR. Nor
// is the first with a body weight saved: `best` is 0 when every one before it had none
export function isPr(set, others, best, bestReps) {
  if (set.kg === 0) {
    const reps = others.filter((s) => s.kg === 0).map((s) => s.reps);
    return bestReps != null && set.reps > Math.max(bestReps, ...reps);
  }
  const lifts = others.map((s) => e1rm(s.kg, s.reps));
  return best > 0 && e1rm(set.kg, set.reps) > Math.max(best, ...lifts);
}
