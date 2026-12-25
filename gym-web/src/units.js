import { rangeCheck } from './numberInput.js';
import { roundToTenth } from './utils.js';
import { LOCALE, t } from './text.js';

// Weights are stored in kg; a member who picks lb in Settings sees and types lb instead
export const KG_PER_LB = 0.45359237;

export const weightUnit = () => (localStorage.getItem('weight-unit') === 'lb' ? 'lb' : 'kg');
export const saveWeightUnit = (unit) => localStorage.setItem('weight-unit', unit);

// kg from the API -> the number to show: lb to 0.1, kg to 0.01 (a set logged as 135 lb is 61.235 kg)
export const fromKg = (kg, unit) =>
  unit === 'lb' ? roundToTenth(kg / KG_PER_LB) : Math.round(kg * 100) / 100;

// The heaviest weight the API takes (1000 kg, check_workout and check_routine), in `unit`
export const maxWeight = (unit) => fromKg(1000, unit);

// A typed weight -> kg for the API, kept to the gram so lb survive the round trip
export const toKg = (weight, unit) =>
  unit === 'lb' ? Math.round(weight * KG_PER_LB * 1000) / 1000 : weight;

// { error, wait } for a body weight typed in `unit` (rangeCheck): the API takes 20 to 500 kg
export function bodyWeightCheck(text, unit) {
  const [min, max] = [fromKg(20, unit), fromKg(500, unit)];
  return rangeCheck(
    text,
    min,
    max,
    t('units.weightMustBeTo', { min, max: max.toLocaleString(LOCALE), unit }),
  );
}

export const heightCheck = (text) => rangeCheck(text, 50, 272, t('units.heightMustBe50To'));

// A weight and a height typed, and both in range: enough for a calorie target (AboutFields, Steps.jsx)
export const aboutDone = ({ weight, height }) =>
  weight !== '' &&
  height !== '' &&
  !bodyWeightCheck(weight, weightUnit()).error &&
  !heightCheck(height).error;

// A weight from the API as a weight box holds it: the number shown, and the exact kg behind it for
// setKg below. Built only here, so the shown number always matches what setKg compares it with
export const weightField = (kg, unit) => ({
  weight: kg == null ? '' : String(fromKg(kg, unit)),
  kg,
});

// A set's weight for the API. `kg` is the exact weight it came from (last time's, or a saved
// workout's); while the number shown is still that one, it's sent unchanged, so 80 kg viewed as
// 176.4 lb stays 80 kg instead of becoming 80.014
export const setKg = (set, unit) =>
  set.kg != null && set.weight === String(fromKg(set.kg, unit))
    ? set.kg
    : toKg(Number(set.weight), unit);
