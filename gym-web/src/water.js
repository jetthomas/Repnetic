import { LOCALE } from './text.js';

// The daily water goal in ml, kept on this device like the weigh-in schedule; set in Account
export const waterGoal = () => Number(localStorage.getItem('water-goal-ml')) || 2000;
export const saveWaterGoal = (ml) => localStorage.setItem('water-goal-ml', ml);

const ML_PER_OZ = 29.5735; // a US fluid ounce
// Members who weigh in lb see fl oz. It's always stored in ml
export const waterUnit = (weightUnit) => (weightUnit === 'lb' ? 'oz' : 'ml');
export const fromMl = (ml, unit) => (unit === 'oz' ? Math.round(ml / ML_PER_OZ) : ml);
export const toMl = (amount, unit) => (unit === 'oz' ? Math.round(amount * ML_PER_OZ) : amount);
// The quick-add amounts in ml: a glass and a bottle (8 and 16 oz in lb mode)
export const amounts = (unit) => (unit === 'oz' ? [237, 473] : [250, 500]);
// "2,000 ml" or "68 oz"
export const waterText = (ml, unit) => `${fromMl(ml, unit).toLocaleString(LOCALE)} ${unit}`;
