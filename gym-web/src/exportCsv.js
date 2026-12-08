import { MEALS } from './meals.js';
import { PARTS } from './measurements.js';
import { typeName } from './setTypes.js';
import { dayKey } from './week.js';

const mealName = Object.fromEntries(MEALS);
const partName = Object.fromEntries(PARTS);

// One cell, quoted when it holds a comma, quote or line break. Text starting with = + - @ gets a
// leading ' so a spreadsheet shows it rather than running it as a formula: exercise names are typed by admins
function cell(value) {
  if (value == null) return '';
  let text = String(value);
  if (typeof value === 'string' && /^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

// GET /me/export's { workouts, food, bodyWeights, water, measurements } as one CSV for Excel or
// Numbers, in five sections: a title row, that section's headings, then a row per set, food,
// weigh-in, day's water or measurement, oldest first (the API sends them in date order). A blank
// row between sections. water and measurements = [] for an API from before them, which doesn't send them
export default function toCsv({ workouts, food, bodyWeights, water = [], measurements = [] }) {
  const sections = [
    [
      'Workouts',
      // On a bodyweight set (a pull-up), Weight is what was added and Body weight the member's;
      // Body weight is blank on any other set
      [
        'Date',
        'Workout',
        'Exercise',
        'Set',
        'Set type',
        'Side',
        'Weight (kg)',
        'Body weight (kg)',
        'Reps',
        'RIR',
      ],
      workouts.flatMap((w) =>
        w.exercises.flatMap((e) =>
          e.sets.map((s, i) => [
            dayKey(new Date(w.date)),
            w.name,
            e.name,
            i + 1,
            // Blank for a normal working set, so a spreadsheet can filter warm-ups out
            s.type && typeName(s.type),
            s.side,
            s.weightKg,
            s.bodyWeightKg,
            s.reps,
            s.rir,
          ]),
        ),
      ),
    ],
    [
      'Calories',
      ['Date', 'Meal', 'Food', 'kcal', 'Protein (g)', 'Carbs (g)', 'Fat (g)'],
      food.map((f) => [
        f.date,
        mealName[f.meal] ?? f.meal,
        f.name,
        f.kcal,
        f.proteinG,
        f.carbsG,
        f.fatG,
      ]),
    ],
    ['Body weight', ['Date', 'Weight (kg)'], bodyWeights.map((b) => [b.date, b.kg])],
    ['Water', ['Date', 'Water (ml)'], water.map((w) => [w.date, w.ml])],
    [
      'Measurements',
      ['Date', 'Body part', 'Measurement (cm)'],
      measurements.map((m) => [m.date, partName[m.part] ?? m.part, m.cm]),
    ],
  ];
  return sections
    .map(([title, headings, rows]) =>
      [[title], headings, ...rows].map((r) => r.map(cell).join(',')).join('\r\n'),
    )
    .join('\r\n\r\n');
}
