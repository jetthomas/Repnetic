import { fromKg } from './units.js';
import { dateOf, LOCALE, t } from './text.js';

// YYYY-MM-DD in the browser's time zone
export const dayKey = (d) => d.toLocaleDateString('en-CA');

export const atNoon = (day) => `${day}T12:00:00`;

// A YYYY-MM-DD day moved by `n` days, at noon so a daylight-saving change can't land it on the wrong day
export function addDays(day, n) {
  const d = new Date(atNoon(day));
  d.setDate(d.getDate() + n);
  return dayKey(d);
}

// Monday to Sunday of the week `today` falls in, each at noon so a daylight-saving change can't shift the day
export function weekDays(today = new Date()) {
  const sinceMonday = (today.getDay() + 6) % 7; // getDay() is 0 on Sunday
  return Array.from(
    { length: 7 },
    (_, i) =>
      new Date(today.getFullYear(), today.getMonth(), today.getDate() - sinceMonday + i, 12),
  );
}

// The days (YYYY-MM-DD) with at least one workout, from when each one started
export const workoutDays = (dates) => new Set(dates.map((d) => dayKey(new Date(d))));

// A date as text, with the year only once it's about 10 months off, when the day and month alone could
// be taken for another year's: "Tue, 24 Nov", "Sun, 2 Jan 2028"
const FAR_MS = 300 * 24 * 60 * 60_000;
export function dateText(date, options) {
  const d = new Date(date);
  return dateOf(d, Math.abs(d - Date.now()) < FAR_MS ? options : { ...options, year: 'numeric' });
}

// "Tue, 24 Nov": a day in History, and in lists of food, weigh-ins, clients and messages
export const shortDate = (date) =>
  dateText(date, { weekday: 'short', day: 'numeric', month: 'short' });

// "24 Nov"
export const dayMonth = (date) => dateText(date, { day: 'numeric', month: 'short' });

// A length of time: "52 min", "2 h 55 min", "3 h". Under half a minute would round to "0 min"
export function duration(sec) {
  if (sec < 30) return t('week.under1Min');
  const min = Math.round(sec / 60);
  if (min < 60) return t('week.min', { min });
  return t(min % 60 ? 'week.hoursMin' : 'week.hours', { h: Math.floor(min / 60), min: min % 60 });
}

// Total weight moved, in kg: weight × reps over every working set (with the body weight on a
// bodyweight set); warm-ups don't count
export const volumeOf = (workout) =>
  workout.exercises
    .flatMap((e) => e.sets)
    .filter((s) => s.type !== 'warmup')
    .reduce((sum, s) => sum + (s.weightKg + (s.bodyWeightKg ?? 0)) * s.reps, 0);

// A saved workout's [label, value] stats, on its page and its share card. `volume` is in kg
export const workoutStats = (workout, volume, unit) => [
  [t('week.duration'), workout.durationSec ? duration(workout.durationSec) : '–'],
  [t('week.sets'), workout.sets],
  [t('week.volume'), `${Math.round(fromKg(volume, unit)).toLocaleString(LOCALE)} ${unit}`],
];

// Weeks in a row (Monday to Sunday) with at least one workout: rest days are part of training, so a
// day-by-day run would rarely pass 1. This week only breaks the run once it's over, so a Monday
// before training doesn't show 0
export function streak(days, today = new Date()) {
  const trainedIn = (monday) => weekDays(monday).some((d) => days.has(dayKey(d)));
  const monday = weekDays(today)[0]; // at noon, so stepping a week can't land on the wrong day
  if (!trainedIn(monday)) monday.setDate(monday.getDate() - 7);
  let n = 0;
  while (trainedIn(monday)) {
    n += 1;
    monday.setDate(monday.getDate() - 7);
  }
  return n;
}

// The most weeks in a row with at least one of these days in them
export function longestStreak(days) {
  const mondays = new Set([...days].map((day) => dayKey(weekDays(new Date(atNoon(day)))[0])));
  let best = 0;
  let run = 0;
  let last = null;
  for (const monday of [...mondays].sort()) {
    run = last && addDays(last, 7) === monday ? run + 1 : 1;
    best = Math.max(best, run);
    last = monday;
  }
  return best;
}

// A month as a calendar shows it: its days at noon in rows of 7, Monday first, with null in the
// gaps before the 1st and after the last day. `month` is any day in it
export function monthDays(month) {
  const y = month.getFullYear();
  const m = month.getMonth();
  const lead = (new Date(y, m, 1).getDay() + 6) % 7; // getDay() is 0 on Sunday
  const count = new Date(y, m + 1, 0).getDate(); // day 0 of next month = this month's last day
  const days = [
    ...Array(lead).fill(null),
    ...Array.from({ length: count }, (_, i) => new Date(y, m, i + 1, 12)),
  ];
  while (days.length % 7) days.push(null);
  return days;
}
