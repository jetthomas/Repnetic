import { addDays, dayKey, duration } from './week.js';
import { t } from './text.js';

// The last 7 days, today included, by the member's own calendar: how many workouts, their sets, and
// the time recorded (a workout logged afterwards has none)
export default function lastWeek(workouts, today = new Date()) {
  const to = dayKey(today);
  const from = addDays(to, -6);
  const recent = workouts.filter((w) => {
    const day = dayKey(new Date(w.date));
    return day >= from && day <= to;
  });
  return {
    workouts: recent.length,
    sets: recent.reduce((n, w) => n + w.sets, 0),
    durationSec: recent.reduce((n, w) => n + (w.durationSec ?? 0), 0),
  };
}

// Its figures as StatRow takes them; "–" for time when none was recorded
export const weekStats = (week) => [
  [t('lastWeek.workouts'), week.workouts],
  [t('lastWeek.sets'), week.sets],
  [t('lastWeek.time'), week.durationSec ? duration(week.durationSec) : '–'],
];
