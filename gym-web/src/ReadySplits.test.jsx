import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { expect, test, vi } from 'vitest';
import { createRoutine, getExercises } from './api';
import seed from '../../exercises.json';
import ReadySplits from './ReadySplits';

vi.mock('./api', () => ({
  getExercises: vi.fn(),
  createRoutine: vi.fn(() => Promise.resolve()),
}));

const token = `x.${btoa(JSON.stringify({ sub: '7' }))}.y`;
// The library as it's seeded, as the API lists it
const library = seed.map((e, i) => ({
  id: i + 1,
  name: e.name,
  primaryMuscles: e.primaryMuscles,
  secondaryMuscles: [],
}));
getExercises.mockResolvedValue(library);

test('a goal and days a week show that split, and one tap adds its routines in order', async () => {
  const onAdded = vi.fn();
  const onClose = vi.fn();
  render(<ReadySplits token={token} free={3} onAdded={onAdded} onClose={onClose} />);
  fireEvent.click(await screen.findByLabelText('Get stronger'));
  fireEvent.click(screen.getByLabelText('5–6 days'));
  expect(screen.getByRole('heading', { name: 'Push day' })).toBeTruthy();
  // Made their own: the bench press swapped for dumbbells, with 4 sets
  const bench = screen.getByLabelText('Barbell Bench Press - Medium Grip, or a substitute');
  const dumbbell = [...bench.options].find((o) => o.text === 'Dumbbell Bench Press');
  fireEvent.change(bench, { target: { value: dumbbell.value } });
  fireEvent.change(screen.getByLabelText('Dumbbell Bench Press sets'), { target: { value: '4' } });
  fireEvent.click(screen.getByRole('button', { name: 'Add these 3 routines' }));
  await waitFor(() => expect(onClose).toHaveBeenCalled());
  expect(onAdded).toHaveBeenCalled();
  expect(createRoutine.mock.calls.map(([, r]) => r.name)).toEqual([
    'Push day',
    'Pull day',
    'Leg day',
  ]);
  expect(createRoutine.mock.calls[0][1].exercises[0]).toMatchObject({
    exerciseId: Number(dumbbell.value),
    sets: 4,
    reps: 5,
  });
});

test('a free member without room for the split is told what to do instead of adding it', async () => {
  render(<ReadySplits token={token} free={1} onAdded={vi.fn()} onClose={vi.fn()} />);
  fireEvent.click(await screen.findByLabelText('5–6 days'));
  expect(screen.queryByRole('button', { name: /Add these/ })).toBeNull();
  expect(screen.getByText(/delete 2 of yours first, or get Plus/)).toBeTruthy();
});

test('3 days, body parts, bodyweight only: a calisthenics plan, added in order', async () => {
  const onClose = vi.fn();
  render(<ReadySplits token={token} free={3} onAdded={vi.fn()} onClose={onClose} />);
  fireEvent.click(await screen.findByLabelText('3 days'));
  expect(screen.getByRole('heading', { name: 'Full body C' })).toBeTruthy();
  fireEvent.click(screen.getByLabelText('Body parts'));
  fireEvent.click(screen.getByLabelText('Bodyweight only'));
  expect(screen.getByRole('heading', { name: 'Chest & triceps' })).toBeTruthy();
  expect(screen.getByLabelText('Pushups, or a substitute')).toBeTruthy();
  // 5–6 days fits the body-part split too, so it stays
  fireEvent.click(screen.getByLabelText('5–6 days'));
  expect(screen.getByRole('heading', { name: 'Back & biceps' })).toBeTruthy();
  createRoutine.mockClear();
  fireEvent.click(screen.getByRole('button', { name: 'Add these 3 routines' }));
  await waitFor(() => expect(onClose).toHaveBeenCalled());
  expect(createRoutine.mock.calls.map(([, r]) => r.name)).toEqual([
    'Chest & triceps',
    'Back & biceps',
    'Legs & shoulders',
  ]);
  const pushups = library.find((e) => e.name === 'Pushups');
  expect(createRoutine.mock.calls[0][1].exercises[0].exerciseId).toBe(pushups.id);
});

test('with the library kept on this phone, it opens with the cursor in the first sets box', () => {
  localStorage.setItem('exercises-7', JSON.stringify(library));
  render(<ReadySplits token={token} free={3} onAdded={vi.fn()} onClose={vi.fn()} />);
  expect(document.activeElement).toBe(screen.getByLabelText('Barbell Squat sets'));
});

test('trying again after one fails adds only the rest, not the first ones twice', async () => {
  createRoutine.mockClear();
  createRoutine
    .mockResolvedValueOnce()
    .mockRejectedValueOnce(new Error("Couldn't connect. Check your internet and try again."));
  const onClose = vi.fn();
  render(<ReadySplits token={token} free={3} onAdded={vi.fn()} onClose={onClose} />);
  fireEvent.click(await screen.findByLabelText('5–6 days'));
  fireEvent.click(screen.getByRole('button', { name: 'Add these 3 routines' }));
  await screen.findByText(/Couldn't connect/);
  expect(screen.queryByRole('heading', { name: 'Push day' }), 'already added').toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Add these 2 routines' }));
  await waitFor(() => expect(onClose).toHaveBeenCalled());
  expect(createRoutine.mock.calls.map(([, r]) => r.name)).toEqual([
    'Push day',
    'Pull day',
    'Pull day',
    'Leg day',
  ]);
});
