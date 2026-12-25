import { fromKg } from './units.js';
import { t } from './text.js';

// The Your lifts chart's weeks (YourLifts.jsx), the last of the 16 GET /me/insights gives
export const WEEKS = 12;

// Each lift's best estimated one-rep max in each of the last 12 weeks it was done: [{ name, points:
// [{ i, value }] }], `i` being the week, 0 to 11. One done in a single week has no trend to show yet
export const trends = (lifts, unit) =>
  lifts
    .map(({ name, est1rmKg }) => ({
      name,
      points: est1rmKg
        .slice(-WEEKS)
        .map((kg, i) => ({ i, value: Math.round(fromKg(kg ?? 0, unit)) }))
        .filter((p) => p.value > 0),
    }))
    .filter((lift) => lift.points.length > 1);

// From the first of those weeks to the last
export function change(points, unit) {
  const by = points.at(-1).value - points[0].value;
  return by === 0
    ? t('lifts.noChange')
    : t(by > 0 ? 'lifts.upBy' : 'lifts.downBy', { by: Math.abs(by), unit });
}
