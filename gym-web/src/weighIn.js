import { addDays } from './week.js';
import { t } from './text.js';

// How often the member means to weigh in, in days (1 = every day). Kept on this device, like the
// weight unit; set in Account, and the Weight card on Calories says when the next one is due
export const weighInEvery = () => Number(localStorage.getItem('weigh-in-every')) || 1;
export const saveWeighInEvery = (days) => localStorage.setItem('weigh-in-every', days);

export const everyText = (days) =>
  days === 1
    ? t('weighIn.everyDay')
    : days === 7
      ? t('weighIn.onceAWeek')
      : t('weighIn.everyDays', { days });

// The body weight that stood on `day` (YYYY-MM-DD): the last weigh-in on or before it. weights: oldest
// first, as the API sends them. undefined = none that early
export const weightOn = (weights, day) => weights.findLast((w) => w.date <= day)?.kg;

// Whether a weigh-in is due `today`, or the day the next one is, counting `every` days from the
// `last` one. Days are YYYY-MM-DD, so they compare as text. null = no weigh-in yet to count from
export function weighInStatus(last, every, today) {
  if (!last) return null;
  const next = addDays(last, every);
  return next <= today ? { due: true } : { due: false, next };
}
