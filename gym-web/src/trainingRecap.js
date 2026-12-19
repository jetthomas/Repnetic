import { addDays, dayKey } from './week';

// A rolling seven-day summary, using the member's local calendar days.
export function trainingRecap(workouts, today = new Date()) {
  const end = dayKey(today);
  const start = addDays(end, -6);
  const recent = workouts.filter((workout) => {
    const date = dayKey(new Date(workout.date));
    return date >= start && date <= end;
  });

  return {
    workouts: recent.length,
    sets: recent.reduce((total, workout) => total + (workout.sets || 0), 0),
    durationSec: recent.reduce((total, workout) => total + (workout.durationSec || 0), 0),
  };
}
