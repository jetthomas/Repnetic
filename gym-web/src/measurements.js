import { rangeCheck } from './numberInput.js';
import { roundToTenth } from './utils.js';
import { t } from './text.js';

// The parts the API takes (nutrition.rs BODY_PARTS), in the order the card lists them
export const PARTS = [
  ['waist', t('measurements.waist')],
  ['chest', t('measurements.chest')],
  ['hips', t('measurements.hips')],
  ['arm', t('measurements.arm')],
  ['thigh', t('measurements.thigh')],
];

const CM_PER_IN = 2.54;
// Members who weigh in lb see inches. It's always stored in cm
export const lengthUnit = (weightUnit) => (weightUnit === 'lb' ? 'in' : 'cm');
// cm from the API -> the number to show: inches to 0.1, cm to 0.01 (as typed)
export const fromCm = (cm, unit) =>
  unit === 'in' ? roundToTenth(cm / CM_PER_IN) : Math.round(cm * 100) / 100;
export const toCm = (n, unit) => (unit === 'in' ? Math.round(n * CM_PER_IN * 100) / 100 : n);

// { error, wait } for a typed measurement (rangeCheck): the API takes 10 to 300 cm. In inches the
// ends are rounded inwards, so a number in range is never just outside it once it's cm
export function measurementCheck(text, unit) {
  const per = unit === 'in' ? CM_PER_IN : 1;
  const min = Math.ceil((10 / per) * 10) / 10;
  const max = Math.floor((300 / per) * 10) / 10;
  return rangeCheck(text, min, max, t('measurements.aMeasurementMustBeTo', { min, max, unit }));
}

// Each part that has been measured, in PARTS order: its name, first and latest. `list` is
// GET /me/measurements, oldest first
export const byPart = (list) =>
  PARTS.flatMap(([part, name]) => {
    const own = list.filter((m) => m.part === part);
    return own.length ? [{ part, name, first: own[0], last: own.at(-1) }] : [];
  });

// "Down 1.5 cm", "Up 0.2 in" or "No change", from the first measurement to the latest
export function changeText(first, last, unit) {
  const change = roundToTenth(fromCm(last.cm, unit) - fromCm(first.cm, unit));
  if (change === 0) return t('measurements.noChange');
  return t(change < 0 ? 'measurements.downBy' : 'measurements.upBy', {
    by: Math.abs(change),
    unit,
  });
}
