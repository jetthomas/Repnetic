import { maxWeight } from './units.js';

// The same limits as check_workout in the API: a set outside them would be refused,
// so it can't be ticked. weight and reps are the strings typed in the inputs.
// The weight cap is the API's 1000 kg, in the member's unit (2,204.6 in lb)
export function validSet({ weight, reps }, unit) {
  const w = Number(weight);
  const n = Number(reps);
  return (
    weight !== '' && w >= 0 && w <= maxWeight(unit) && Number.isInteger(n) && n >= 1 && n <= 1000
  );
}
