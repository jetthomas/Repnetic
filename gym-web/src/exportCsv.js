import { MEALS } from './meals.js';
import { PARTS } from './measurements.js';
import { typeName } from './setTypes.js';
import { supersetIds } from './supersets.js';
import { dayKey } from './week.js';

const mealName = Object.fromEntries(MEALS);
const partName = Object.fromEntries(PARTS);

// Seconds as h:mm:ss, which spreadsheets and the import read as a length
const two = (n) => String(n).padStart(2, '0');
const length = (sec) =>
  sec && `${Math.floor(sec / 3600)}:${two(Math.floor(sec / 60) % 60)}:${two(sec % 60)}`;

// Each exercise's superset as a number, blank when it's on its own
const supersets = (exercises) => {
  const ids = supersetIds(exercises.map((e) => ({ withNext: e.supersetWithNext })));
  return ids.map((id) => (ids.filter((x) => x === id).length > 1 ? id + 1 : null));
};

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
// row between sections. The import reads it back (OWN in importCsv.js), so a heading changed here
// changes there too. water and measurements = [] for an API from before them, which doesn't send them
export default function toCsv({ workouts, food, bodyWeights, water = [], measurements = [] }) {
  const sections = [
    [
      'Workouts',
      // On a bodyweight set (a pull-up), Weight is what was added and Body weight the member's;
      // Body weight is blank on any other set. Notes are the exercise's, on its first set only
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
        'Notes',
        'Start time',
        'Duration',
        'Superset',
        'Workout notes',
      ],
      workouts.flatMap((w) => {
        const at = new Date(w.date);
        const together = supersets(w.exercises);
        return w.exercises.flatMap((e, k) =>
          e.sets.map((s, i) => [
            dayKey(at),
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
            i === 0 ? e.notes : null,
            `${two(at.getHours())}:${two(at.getMinutes())}`,
            length(w.durationSec),
            together[k],
            k === 0 && i === 0 ? w.notes : null,
          ]),
        );
      }),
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
