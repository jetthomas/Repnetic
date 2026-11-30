import { setKg } from './units.js';

// A routine's rows as typed (RoutineEditor, ReadySplits) -> its exercises as the routines API takes
// them: blank sets are 1, and blank reps, weight and RIR are no target
export const routineExercises = (items, unit) =>
  items.map((it, i) => ({
    exerciseId: it.exerciseId,
    sets: Number(it.sets) || 1,
    reps: it.reps === '' ? null : Number(it.reps),
    weightKg: it.weight === '' ? null : setKg(it, unit),
    rir: it.rir === '' ? null : Number(it.rir),
    supersetWithNext: !!it.withNext && i < items.length - 1,
  }));
