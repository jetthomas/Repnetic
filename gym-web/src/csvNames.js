// What an export's cells call each set type, meal and body part. In English whatever language the app
// is in, as the file's headings are, so a log exported in one language reads back in another
const NAMES = {
  warmup: 'Warm-up',
  drop: 'Drop set',
  failure: 'To failure',
  breakfast: 'Breakfast',
  lunch: 'Lunch',
  dinner: 'Dinner',
  snacks: 'Snacks',
  waist: 'Waist',
  chest: 'Chest',
  hips: 'Hips',
  arm: 'Arm',
  thigh: 'Thigh',
};
export const csvName = (key) => NAMES[key] ?? key;
export const fromCsvName = (name) => Object.keys(NAMES).find((key) => NAMES[key] === name) ?? name;
