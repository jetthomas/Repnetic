import { rangeCheck } from './numberInput.js';
import { maxWeight } from './units.js';
import { LOCALE, t } from './text.js';

// What a set may hold, as check_workout in the API has it: { error, wait } for each box as typed
// (rangeCheck). The weight cap is the API's 1000 kg, in the member's unit (2,204.6 in lb)
export const repsCheck = (text) => rangeCheck(text, 1, 1000, t('setLimits.repsMustBe1To'));
export function setWeightCheck(text, unit) {
  const max = maxWeight(unit);
  return rangeCheck(
    text,
    0,
    max,
    t('setLimits.weightMustBe0To', { max: max.toLocaleString(LOCALE), unit }),
  );
}

// A set outside those limits would be refused, so it can't be ticked. weight and reps are the
// strings typed in the inputs
export const validSet = ({ weight, reps }, unit) =>
  weight !== '' &&
  reps !== '' &&
  Number.isInteger(Number(reps)) &&
  !setWeightCheck(weight, unit).error &&
  !repsCheck(reps).error;
