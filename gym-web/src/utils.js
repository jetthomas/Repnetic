export const roundToTenth = (n) => Math.round(n * 10) / 10;

export const dayMonthText = (date) =>
  new Date(date).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
