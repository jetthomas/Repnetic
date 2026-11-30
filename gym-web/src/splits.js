// Ready-made splits for the Routines screen (ReadySplits.jsx): the member picks a goal and how many
// days a week they train, and gets that split's routines, each exercise with sets and reps for the
// goal. The exercises are the library's classics, named as exercises.json names them

// [id, label, the main lifts' [sets, reps], the other exercises']
export const GOALS = [
  ['muscle', 'Build muscle', [4, 8], [3, 12]],
  ['strength', 'Get stronger', [5, 5], [3, 8]],
  ['fat', 'Lose fat', [3, 10], [3, 12]],
];

// [id, label, the split it gets]
export const DAYS = [
  ['2-3', '2–3 days', 'Full body'],
  ['4', '4 days', 'Upper / lower'],
  ['5-6', '5–6 days', 'Push, pull, legs'],
];

// Each split's routines: [name, exercises]. The first two of each are its main lifts. None has more
// than 3 routines, the most a free member keeps
const SPLITS = {
  '2-3': [
    [
      'Full body A',
      [
        'Barbell Squat',
        'Barbell Bench Press - Medium Grip',
        'Bent Over Barbell Row',
        'Dumbbell Shoulder Press',
        'Lying Leg Curls',
      ],
    ],
    [
      'Full body B',
      [
        'Romanian Deadlift',
        'Standing Military Press',
        'Wide-Grip Lat Pulldown',
        'Incline Dumbbell Press',
        'Dumbbell Lunges',
      ],
    ],
  ],
  4: [
    [
      'Upper body',
      [
        'Barbell Bench Press - Medium Grip',
        'Bent Over Barbell Row',
        'Dumbbell Shoulder Press',
        'Wide-Grip Lat Pulldown',
        'Barbell Curl',
        'Triceps Pushdown',
      ],
    ],
    [
      'Lower body',
      [
        'Barbell Squat',
        'Romanian Deadlift',
        'Leg Press',
        'Lying Leg Curls',
        'Standing Calf Raises',
      ],
    ],
  ],
  '5-6': [
    [
      'Push day',
      [
        'Barbell Bench Press - Medium Grip',
        'Dumbbell Shoulder Press',
        'Incline Dumbbell Press',
        'Side Lateral Raise',
        'Triceps Pushdown',
      ],
    ],
    [
      'Pull day',
      ['Bent Over Barbell Row', 'Pullups', 'Seated Cable Rows', 'Face Pull', 'Barbell Curl'],
    ],
    [
      'Leg day',
      [
        'Barbell Squat',
        'Romanian Deadlift',
        'Leg Press',
        'Lying Leg Curls',
        'Standing Calf Raises',
      ],
    ],
  ],
};

// Good substitutes for each exercise in the plans, for a gym without the kit or a member who'd rather:
// the same movement, much the same muscles
const SUBSTITUTES = {
  'Barbell Squat': ['Front Barbell Squat', 'Goblet Squat', 'Smith Machine Squat', 'Hack Squat'],
  'Barbell Bench Press - Medium Grip': [
    'Dumbbell Bench Press',
    'Machine Bench Press',
    'Smith Machine Bench Press',
    'Pushups',
  ],
  'Bent Over Barbell Row': ['One-Arm Dumbbell Row', 'T-Bar Row with Handle', 'Seated Cable Rows'],
  'Dumbbell Shoulder Press': [
    'Arnold Dumbbell Press',
    'Machine Shoulder (Military) Press',
    'Standing Military Press',
  ],
  'Lying Leg Curls': ['Seated Leg Curl', 'Glute Ham Raise', 'Stiff-Legged Dumbbell Deadlift'],
  'Romanian Deadlift': ['Stiff-Legged Dumbbell Deadlift', 'Barbell Hip Thrust', 'Good Morning'],
  'Standing Military Press': [
    'Seated Barbell Military Press',
    'Dumbbell Shoulder Press',
    'Machine Shoulder (Military) Press',
  ],
  'Wide-Grip Lat Pulldown': ['Close-Grip Front Lat Pulldown', 'Pullups', 'Chin-Up'],
  'Incline Dumbbell Press': [
    'Barbell Incline Bench Press - Medium Grip',
    'Smith Machine Incline Bench Press',
  ],
  'Dumbbell Lunges': ['Barbell Walking Lunge', 'Split Squat with Dumbbells', 'Dumbbell Step Ups'],
  'Barbell Curl': ['Dumbbell Bicep Curl', 'EZ-Bar Curl', 'Hammer Curls', 'Preacher Curl'],
  'Triceps Pushdown': [
    'Cable Rope Overhead Triceps Extension',
    'Lying Triceps Press',
    'Dips - Triceps Version',
    'Close-Grip Barbell Bench Press',
  ],
  'Leg Press': ['Hack Squat', 'Goblet Squat', 'Smith Machine Squat'],
  'Standing Calf Raises': [
    'Seated Calf Raise',
    'Calf Press On The Leg Press Machine',
    'Smith Machine Calf Raise',
  ],
  'Side Lateral Raise': [
    'Cable Seated Lateral Raise',
    'Seated Side Lateral Raise',
    'Lateral Raise - With Bands',
  ],
  Pullups: ['Chin-Up', 'Wide-Grip Lat Pulldown', 'Close-Grip Front Lat Pulldown'],
  'Seated Cable Rows': ['One-Arm Dumbbell Row', 'T-Bar Row with Handle', 'Bent Over Barbell Row'],
  'Face Pull': ['Reverse Flyes', 'Reverse Machine Flyes', 'Cable Rear Delt Fly'],
};

// The split's routines for `goal` and `days`, each exercise as the routine editor's rows hold it
// (RoutineItem), with `options`: it and its substitutes, to swap between. Found in the shared library,
// not a member's own exercises. One the library no longer has gives way to its first substitute
// that it does have, and is left out if none
export function splitFor(goal, days, library) {
  const [, , main, other] = GOALS.find(([id]) => id === goal);
  const byName = new Map(library.filter((e) => !e.mine).map((e) => [e.name, e]));
  return SPLITS[days]
    .map(([name, exercises]) => ({
      name,
      exercises: exercises.flatMap((exercise, i) => {
        const options = [exercise, ...SUBSTITUTES[exercise]]
          .map((n) => byName.get(n))
          .filter(Boolean)
          .map((e) => ({ id: e.id, name: e.name }));
        if (!options.length) return [];
        const [sets, reps] = i < 2 ? main : other;
        return [
          {
            exerciseId: options[0].id,
            name: options[0].name,
            sets: String(sets),
            reps: String(reps),
            weight: '',
            rir: '',
            options,
          },
        ];
      }),
    }))
    .filter((r) => r.exercises.length > 0);
}
