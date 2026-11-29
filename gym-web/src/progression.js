// Plus: the weight to try today, from last time's sets, as Boostcamp's auto progression does.
// If every working set reached the target reps (the routine's, else the first set's) and none was
// all-out (RIR 0, or marked as to failure): one step up from the heaviest. Otherwise stay at it.
// Returns { kg, up }, or null when there's nothing to go on
export function suggest(previous, targetReps, stepKg) {
  const working = previous.filter((s) => s.type !== 'warmup');
  if (!working.length || !stepKg) return null;
  const target = targetReps ?? working[0].reps;
  const top = Math.max(...working.map((s) => s.weightKg));
  const hard = working.some((s) => s.rir === 0 || s.type === 'failure');
  const up = !hard && working.every((s) => s.reps >= target);
  return { kg: up ? Math.round((top + stepKg) * 1000) / 1000 : top, up };
}

const NO_WEIGHT = ['body only', 'bands', 'exercise ball', 'foam roll', 'medicine ball'];

// One step up, in kg: 2 kg for dumbbells and kettlebells, 2.5 kg for the rest, or 5 lb in lb.
// 0 for exercises without a weight to add (bodyweight, bands), which get no suggestion
export function stepKg(equipment, unit) {
  if (NO_WEIGHT.includes(equipment)) return 0;
  if (unit === 'lb') return 5 * 0.45359237;
  return ['dumbbell', 'kettlebells'].includes(equipment) ? 2 : 2.5;
}

// The estimated one-rep max of a set (Epley), the same as the API's for PRs and progress charts
export const e1rm = (kg, reps) => kg * (1 + reps / 30);

// Whether a set ({ kg, reps }) is a PR: it beats the best before this workout and `others`, the
// working sets ticked in it so far. A loaded set is judged on its estimated one-rep max. One with no
// weight (a pull-up, a dip) is judged on its reps, since its one-rep max is always 0. `best` and
// `bestReps` come from /exercises/{id}/best; null = nothing to beat yet, so a first time is no PR
export function isPr(set, others, best, bestReps) {
  if (set.kg === 0) {
    const reps = others.filter((s) => s.kg === 0).map((s) => s.reps);
    return bestReps != null && set.reps > Math.max(bestReps, ...reps);
  }
  const lifts = others.map((s) => e1rm(s.kg, s.reps));
  return best != null && e1rm(set.kg, set.reps) > Math.max(best, ...lifts);
}
