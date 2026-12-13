import { render, screen } from '@testing-library/react';
import { expect, test, vi } from 'vitest';
import { getBest } from './api';
import { keepExercises } from './exerciseCache';
import NextUp from './NextUp';

vi.mock('./api', () => ({ getBest: vi.fn(), getLastSets: vi.fn() }));
const bench = { exerciseId: 4, name: 'Bench Press', equipment: 'barbell', sets: 3, reps: 5 };
const squat = { exerciseId: 6, name: 'Barbell Squat', equipment: 'barbell', sets: 5, reps: 5 };
const next = (first) => ({ routine: { id: 1, name: 'Day A', exercises: [first] }, last: null });
const props = {
  token: `x.${btoa(JSON.stringify({ sub: '7' }))}.y`,
  date: 'Tuesday 8 December',
  onStart: vi.fn(),
};

test('the weight to try is only for Plus, and only for the exercise it was worked out for', async () => {
  getBest.mockResolvedValueOnce({ next: { up: true, topKg: 60 } });
  const { rerender, container } = render(<NextUp {...props} plus next={next(bench)} />);
  const standIn = () => container.querySelector('.skeleton-text');
  expect(standIn(), 'a stand-in holds the line while the weight loads').not.toBeNull();
  await screen.findByText('Try 62.5 kg on Bench Press: you hit every rep last time.');
  expect(standIn(), 'and goes once the weight comes').toBeNull();

  getBest.mockReturnValueOnce(new Promise(() => {})); // the squat's answer hasn't come
  rerender(<NextUp {...props} plus next={next(squat)} />);
  expect(screen.queryByText(/62\.5/), "the bench's weight isn't shown on the squat").toBeNull();
  expect(standIn(), 'the stand-in holds the line again').not.toBeNull();

  rerender(<NextUp {...props} plus={false} next={next(bench)} />);
  expect(screen.queryByText(/^Try /), 'nor once Plus has ended').toBeNull();
});

test("the card names each exercise's main muscle once, from the library kept on the phone", () => {
  const routine = { id: 1, name: 'Push', exercises: [bench, { ...bench, exerciseId: 5 }, squat] };
  render(<NextUp {...props} next={{ routine, last: null }} />);
  expect(screen.queryByText(/Chest/), 'no library kept yet: the line is left out').toBeNull();

  keepExercises('7', [
    { id: 4, primaryMuscles: ['chest'] },
    { id: 5, primaryMuscles: ['chest', 'triceps'] },
    { id: 6, primaryMuscles: ['quadriceps'] },
  ]);
  render(<NextUp {...props} next={{ routine: { ...routine }, last: null }} />);
  expect(screen.getByText('Chest · Quadriceps')).toBeTruthy();
  localStorage.clear();
});
