import { num } from './text.js';

// onChange for a box that takes a decimal number (a weight, a height): digits and one decimal mark.
// It starts with a digit, so the box never holds a lone "." (not a number: type 0.5, not .5).
// iPhones in many regions show "," on the number keypad, so it's taken too and kept as "."
export const decimal = (set) => (e) => {
  const value = e.target.value.replace(',', '.');
  if (/^(\d+\.?\d*)?$/.test(value)) set(value);
};

// What such a box shows for the number kept: 72.5, or 72,5 where that's how it's written
const mark = num(0.5)[1];
export const inBox = (text) => String(text ?? '').replace('.', mark);

// A number box's { error, wait } as typed, for Field.jsx: no error when it's blank or min to max.
// Under min waits for a pause in typing, as the number may be on its way up; over max can't be
// typed back into range, so it shows at once
export function rangeCheck(text, min, max, message) {
  const n = Number(text);
  if (text === '' || (n >= min && n <= max)) return { error: '' };
  return { error: message, wait: n < min };
}

// onChange for a box that takes a whole number (reps, calories): digits only, up to `max` of them
export const digits =
  (set, max = Infinity) =>
  (e) => {
    if (/^\d*$/.test(e.target.value) && e.target.value.length <= max) set(e.target.value);
  };

// A number box's text -> what the API takes: null when it's blank
export const numberOrNull = (text) => (text === '' ? null : Number(text));
