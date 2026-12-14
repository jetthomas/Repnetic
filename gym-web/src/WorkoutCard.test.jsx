import { render, screen } from '@testing-library/react';
import { expect, test, vi } from 'vitest';
import { shortDate } from './week';
import WorkoutCard from './WorkoutCard';

// The card's exercise list isn't what's tested here
vi.mock('./api', () => ({ getWorkout: vi.fn(() => new Promise(() => {})) }));

const card = (last) =>
  render(<WorkoutCard token="x.e30.y" last={last} onStart={vi.fn()} onOpen={vi.fn()} />);

test('Last workout says which, when, its sets and how long in words', () => {
  card({ id: 1, name: 'Push A', date: '2026-12-08T09:00:00', durationSec: 3960, sets: 18 });
  expect(screen.getByRole('region', { name: 'Last workout' })).toBeTruthy();
  expect(screen.getByText(shortDate('2026-12-08T09:00:00'))).toBeTruthy();
  expect(document.querySelector('.last-sum').textContent).toBe('Push A 18 sets in 66 min');
});

test('with no duration the line just says the sets', () => {
  card({ id: 1, name: 'Legs', date: '2026-12-06T09:00:00', durationSec: null, sets: 20 });
  expect(document.querySelector('.last-sum').textContent).toBe('Legs 20 sets');
});

test('with no workouts yet the heading is Workout', () => {
  card(undefined);
  expect(screen.getByRole('region', { name: 'Workout' })).toBeTruthy();
  expect(screen.getByText('No workouts yet. Start your first one.')).toBeTruthy();
});
