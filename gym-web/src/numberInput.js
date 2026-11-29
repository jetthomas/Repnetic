// onChange for a box that takes a decimal number (a weight, a height): digits and one decimal mark.
// It starts with a digit, so the box never holds a lone "." (not a number: type 0.5, not .5).
// iPhones in many regions show "," on the number keypad, so it's taken too and kept as "."
export const decimal = (set) => (e) => {
  const value = e.target.value.replace(',', '.');
  if (/^(\d+\.?\d*)?$/.test(value)) set(value);
};

// onChange for a box that takes a whole number (reps, calories): digits only
export const digits = (set) => (e) => {
  if (/^\d*$/.test(e.target.value)) set(e.target.value);
};
