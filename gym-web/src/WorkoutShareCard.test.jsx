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
    'To failure\u2003BW + 10 kg × 6',
    'L\u200330 kg × 10',
  ]);
});

test('the body fills in the muscles worked: full where aimed at, dimmer where only helped', () => {
  const workout = {
    name: 'Push',
    date: '2026-12-05',
    sets: 2,
    exercises: [
      { exerciseId: 1, name: 'Bench', sets: [set(80, 8)] },
      { exerciseId: 2, name: 'Dip', sets: [set(0, 10)] },
      // Warm-ups only: its muscles stay grey
      { exerciseId: 3, name: 'Curl', sets: [set(10, 10, { type: 'warmup' })] },
    ],
  };
  const library = [
    { id: 1, primaryMuscles: ['chest'], secondaryMuscles: ['triceps'] },
    { id: 2, primaryMuscles: ['triceps'], secondaryMuscles: ['chest', 'shoulders'] },
    { id: 3, primaryMuscles: ['biceps'], secondaryMuscles: [] },
  ];
  const opacities = (library) => {
    const { container } = render(
      <WorkoutShareCard workout={workout} unit="kg" volume={0} library={library} />,
    );
    return [...container.querySelectorAll('.muscle-heat')]
      .map((p) => p.style.getPropertyValue('--heat'))
      .filter((heat) => heat !== '0%');
  };
  // Chest (front), triceps (back) full; shoulders (front and back) dimmer; each drawn twice, mirrored
  expect(opacities(library).sort()).toEqual([
    '100%',
    '100%',
    '100%',
    '100%',
    '40%',
    '40%',
    '40%',
    '40%',
  ]);
  // No library, no body
  expect(opacities(null)).toEqual([]);
});
