// Ready-made splits, for the Workout tab (ReadySplits.jsx) and a new member's first day (FirstDay.jsx):
// the member picks a goal, how many days a week they train and, where two splits fit, which one, and
// gets that split's routines, each exercise with sets and reps for the goal. At the gym or bodyweight
// only: a bodyweight plan is the gym plan with each exercise traded for its calisthenics stand-in
// (BODYWEIGHT). The exercises are the library's classics, named as exercises.json names them
import { t } from './text.js';

// [id, label, the main lifts' [sets, reps], the other exercises']
export const GOALS = [
  ['muscle', t('splits.buildMuscle'), [4, 8], [3, 12]],
  ['strength', t('splits.getStronger'), [5, 5], [3, 8]],
  ['fat', t('splits.loseFat'), [3, 10], [3, 12]],
];

// [id, label, the splits that fit: [split id, label]], the first the one picked to start with
export const DAYS = [
  ['2', t('splits.2Days'), [['full-2', t('splits.fullBody')]]],
  [
    '3',
    t('splits.3Days'),
    [
      ['full-3', t('splits.fullBody')],
      ['parts', t('splits.bodyParts')],
    ],
  ],
  ['4', t('splits.4Days'), [['upper-lower', t('splits.upperLower')]]],
  [
    '5-6',
    t('splits.56Days'),
    [
      ['ppl', t('splits.pushPullLegs')],
      ['parts', t('splits.bodyParts')],
    ],
  ],
];

// [id, label]
export const EQUIPMENT = [
  ['gym', t('splits.gym')],
  ['bodyweight', t('splits.bodyweightOnly')],
];

// Full body A and B make the 2-day split; with C, the 3-day one
const FULL_A = [
  t('splits.fullBodyA'),
  [
    'Barbell Squat',
    'Barbell Bench Press - Medium Grip',
    'Bent Over Barbell Row',
    'Dumbbell Shoulder Press',
    'Lying Leg Curls',
  ],
];
const FULL_B = [
  t('splits.fullBodyB'),
  [
    'Romanian Deadlift',
    'Standing Military Press',
    'Wide-Grip Lat Pulldown',
    'Incline Dumbbell Press',
    'Dumbbell Lunges',
  ],
];
const FULL_C = [
  t('splits.fullBodyC'),
  ['Barbell Deadlift', 'Dumbbell Bench Press', 'Pullups', 'Leg Press', 'Side Lateral Raise'],
];

// Each split's routines: [name, exercises]. The first two of each are its main lifts. None has more
// than 3 routines, the most a free member keeps
const SPLITS = {
  'full-2': [FULL_A, FULL_B],
  'full-3': [FULL_A, FULL_B, FULL_C],
  'upper-lower': [
    [
      t('splits.upperBody'),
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
      t('splits.lowerBody'),
      [
        'Barbell Squat',
        'Romanian Deadlift',
        'Leg Press',
        'Lying Leg Curls',
        'Standing Calf Raises',
      ],
    ],
  ],
  ppl: [
    [
      t('splits.pushDay'),
      [
        'Barbell Bench Press - Medium Grip',
        'Dumbbell Shoulder Press',
        'Incline Dumbbell Press',
        'Side Lateral Raise',
        'Triceps Pushdown',
      ],
    ],
    [
      t('splits.pullDay'),
      ['Bent Over Barbell Row', 'Pullups', 'Seated Cable Rows', 'Face Pull', 'Barbell Curl'],
    ],
    [
      t('splits.legDay'),
      [
        'Barbell Squat',
        'Romanian Deadlift',
        'Leg Press',
        'Lying Leg Curls',
        'Standing Calf Raises',
      ],
    ],
  ],
  parts: [
    [
      t('splits.chestTriceps'),
      [
        'Barbell Bench Press - Medium Grip',
        'Incline Dumbbell Press',
        'Dumbbell Flyes',
        'Triceps Pushdown',
        'Cable Rope Overhead Triceps Extension',
      ],
    ],
    [
      t('splits.backBiceps'),
      ['Bent Over Barbell Row', 'Pullups', 'Seated Cable Rows', 'Barbell Curl', 'Hammer Curls'],
    ],
    [
      t('splits.legsShoulders'),
      [
        'Barbell Squat',
        'Romanian Deadlift',
        'Dumbbell Shoulder Press',
        'Lying Leg Curls',
        'Side Lateral Raise',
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
  'Barbell Deadlift': ['Trap Bar Deadlift', 'Romanian Deadlift', 'Sumo Deadlift', 'Rack Pulls'],
  'Dumbbell Bench Press': ['Barbell Bench Press - Medium Grip', 'Machine Bench Press', 'Pushups'],
  'Dumbbell Flyes': ['Cable Crossover', 'Incline Dumbbell Flyes', 'Butterfly'],
  'Hammer Curls': [
    'Alternate Hammer Curl',
    'Cross Body Hammer Curl',
    'Cable Hammer Curls - Rope Attachment',
  ],
  'Cable Rope Overhead Triceps Extension': [
    'Lying Triceps Press',
    'Tricep Dumbbell Kickback',
    'Triceps Pushdown',
  ],
};

// What to do in place of a workout's `exercise` (its machine is taken), as library exercises: the one it
// was itself swapped in for (`from`, an id), so there's always a way back, then its substitutes. One
// that's only ever a substitute gets the exercise it stands in for, and that one's others. [] for most
// of the library, which has none picked
export function standInsFor({ id, name, from }, library) {
  const main = SUBSTITUTES[name]
    ? name
    : Object.keys(SUBSTITUTES).find((n) => SUBSTITUTES[n].includes(name));
  const others = main ? [main, ...SUBSTITUTES[main]] : [];
  const found = [
    library.find((e) => e.id === from),
    ...others.map((n) => library.find((e) => e.name === n && !e.mine)),
  ];
  return [...new Set(found)].filter((e) => e && e.id !== id);
}

// Each plan exercise's calisthenics stand-ins, best first, for the bodyweight plans. A pull-up bar and
// dip bars (or rings) are the only kit. Side raises have none, as no bodyweight move works the side
// delts, so a bodyweight plan leaves them out; calf raises, which body weight barely loads, give their
// place to a hanging leg raise, as calisthenics plans do
const BODYWEIGHT = {
  'Barbell Squat': ['Bodyweight Squat', 'Single-Leg High Box Squat', 'Freehand Jump Squat'],
  'Leg Press': ['Split Squats', 'Freehand Jump Squat', 'Bodyweight Walking Lunge'],
  'Dumbbell Lunges': ['Bodyweight Walking Lunge', 'Split Squats', 'Step-up with Knee Raise'],
  'Romanian Deadlift': [
    'Single Leg Glute Bridge',
    'Hyperextensions With No Hyperextension Bench',
    'Butt Lift (Bridge)',
  ],
  'Barbell Deadlift': [
    'Hyperextensions With No Hyperextension Bench',
    'Single Leg Glute Bridge',
    'Butt Lift (Bridge)',
  ],
  'Lying Leg Curls': [
    'Natural Glute Ham Raise',
    'Floor Glute-Ham Raise',
    'Single Leg Glute Bridge',
  ],
  'Standing Calf Raises': ['Hanging Leg Raise', 'Plank'],
  'Barbell Bench Press - Medium Grip': ['Pushups', 'Dips - Chest Version', 'Push-Up Wide'],
  'Dumbbell Bench Press': ['Pushups', 'Push-Up Wide', 'Dips - Chest Version'],
  'Incline Dumbbell Press': ['Push-Ups With Feet Elevated', 'Decline Push-Up'],
  'Dumbbell Flyes': ['Dips - Chest Version', 'Push-Up Wide', 'Single-Arm Push-Up'],
  'Dumbbell Shoulder Press': ['Handstand Push-Ups', 'Push-Ups With Feet Elevated'],
  'Standing Military Press': ['Handstand Push-Ups', 'Push-Ups With Feet Elevated'],
  'Side Lateral Raise': [],
  'Triceps Pushdown': ['Dips - Triceps Version', 'Bench Dips', 'Push-Ups - Close Triceps Position'],
  'Cable Rope Overhead Triceps Extension': [
    'Body Tricep Press',
    'Push-Ups - Close Triceps Position',
    'Bench Dips',
  ],
  Pullups: ['Pullups', 'Chin-Up', 'V-Bar Pullup', 'Wide-Grip Rear Pull-Up'],
  'Wide-Grip Lat Pulldown': ['Wide-Grip Rear Pull-Up', 'Pullups', 'Chin-Up'],
  'Bent Over Barbell Row': ['Inverted Row', 'Bodyweight Mid Row', 'Suspended Row'],
  'Seated Cable Rows': ['Inverted Row', 'Bodyweight Mid Row', 'Suspended Row'],
  'Face Pull': ['Scapular Pull-Up', 'Bodyweight Mid Row'],
  'Barbell Curl': ['Chin-Up', 'Mixed Grip Chin'],
  'Hammer Curls': ['Mixed Grip Chin', 'Chin-Up'],
};

// The routines of `split` (an id from DAYS) for `goal`, each exercise as the routine editor's rows hold
// it (RoutineItem), with `options`: it and its substitutes, to swap between; `bodyweight` trades each
// for its calisthenics stand-ins. Found in the shared library, not a member's own exercises. One the
// library no longer has gives way to its first substitute that it does have, and is left out if none
export function splitFor(goal, split, library, bodyweight = false) {
  const [, , main, other] = GOALS.find(([id]) => id === goal);
  const byName = new Map(library.filter((e) => !e.mine).map((e) => [e.name, e]));
  return SPLITS[split]
    .map(([name, exercises]) => {
      // Each exercise once a routine: in a bodyweight plan both rows would be inverted rows otherwise
      const used = new Set();
      return {
        name,
        exercises: exercises.flatMap((exercise, i) => {
          const options = (bodyweight ? BODYWEIGHT[exercise] : [exercise, ...SUBSTITUTES[exercise]])
            .filter((n) => !used.has(n))
            .map((n) => byName.get(n))
            .filter(Boolean)
            .map((e) => ({ id: e.id, name: e.name }));
          if (!options.length) return [];
          used.add(options[0].name);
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
      };
    })
    .filter((r) => r.exercises.length > 0);
}
