// The smaller screens moved onto useLoad that do more than show what they load
import { render, screen, waitFor } from '@testing-library/react';
import { expect, test, vi } from 'vitest';
import { getExercises, getMuscles } from './api';
import { keepExercises, keptExercises } from './exerciseCache';
import ExercisePicker from './ExercisePicker';
import MuscleMap from './musclemap';
import WeeklySets from './WeeklySets';

// No signal: the picker's Recent fails too, and it lists A to Z without it
vi.mock('./api', () => ({
  getExercises: vi.fn(),
  getMuscles: vi.fn(),
  getRecentExercises: vi.fn(() => Promise.reject(new Error("Couldn't connect."))),
}));
const token = `x.${btoa(JSON.stringify({ sub: '7' }))}.y`;
const squat = { id: 1, name: 'Squat', primaryMuscles: ['quadriceps'], secondaryMuscles: [] };

test('the exercise picker keeps the library it downloads, and uses it with no signal', async () => {
  getExercises.mockResolvedValueOnce([squat]);
  const first = render(<ExercisePicker token={token} onPick={vi.fn()} onClose={vi.fn()} />);
  await screen.findByText('Squat');
  expect(keptExercises('7')).toEqual([squat]);
  first.unmount();

  getExercises.mockRejectedValueOnce(new Error('No signal'));
  render(<ExercisePicker token={token} onPick={vi.fn()} onClose={vi.fn()} />);
  expect(await screen.findByText('Squat')).toBeTruthy();
  expect(screen.queryByRole('alert')).toBeNull();
});

test('with no signal and nothing kept, the picker says why', async () => {
  keepExercises('8', [squat]); // someone else's copy doesn't count
  getExercises.mockRejectedValueOnce(new Error('No signal'));
  render(<ExercisePicker token={token} onPick={vi.fn()} onClose={vi.fn()} />);
  expect((await screen.findByRole('alert')).textContent).toBe('No signal');
});

test('weekly sets and the muscle map explain a failed load in their own words', async () => {
  getMuscles.mockRejectedValue(new Error('500'));
  render(<WeeklySets token={token} plus />);
  render(<MuscleMap token={token} plus />);
  await waitFor(() => expect(screen.getAllByRole('alert')).toHaveLength(2));
  expect(
    screen
      .getAllByRole('alert')
      .map((a) => a.textContent)
      .sort(),
  ).toEqual([
    "Couldn't load your progress. Check your signal and try again.",
    "Couldn't load your sets. Check your signal and try again.",
  ]);
});

test('weekly sets loads nothing for a free member', () => {
  render(<WeeklySets token={token} plus={false} />);
  expect(getMuscles).not.toHaveBeenCalled();
});
