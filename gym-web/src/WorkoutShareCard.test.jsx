import { render } from '@testing-library/react';
import { expect, test } from 'vitest';
import WorkoutShareCard from './WorkoutShareCard';

const set = (weightKg, reps, extra) => ({ weightKg, reps, type: null, side: null, ...extra });

test('each set is a chip: warm-ups left out, a bodyweight set as BW, its type and side first', () => {
  const workout = {
    name: 'Pull day',
    date: '2026-12-05',
    durationSec: 3600,
    sets: 3,
    exercises: [
      {
        name: 'Pull-up',
        sets: [
          set(0, 5, { type: 'warmup', bodyWeightKg: 75 }),
          set(0, 10, { bodyWeightKg: 75 }),
          set(10, 6, { bodyWeightKg: 75, type: 'failure' }),
        ],
      },
      { name: 'Row', sets: [set(30, 10, { side: 'L' })] },
    ],
  };
  const { container } = render(<WorkoutShareCard workout={workout} unit="kg" volume={1810} />);
  expect([...container.querySelectorAll('.share-sets li')].map((li) => li.textContent)).toEqual([
    'BW × 10',
    'To failure · BW + 10 kg × 6',
    'L · 30 kg × 10',
  ]);
});
