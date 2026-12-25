import { render, screen } from '@testing-library/react';
import { expect, test, vi } from 'vitest';
import WorkoutCard from './WorkoutCard';

const card = (props) => render(<WorkoutCard onStart={vi.fn()} {...props} />);

test('a workout in progress says which one and how far it got, with Resume', () => {
  const sets = [{ done: true }, { done: false }];
  card({ draft: { name: 'Leg day', exercises: [{ sets }, { sets: [{ done: false }] }] } });
  expect(screen.getByRole('region', { name: 'Leg day' })).toBeTruthy();
  expect(screen.getByText('1 of 3 sets done')).toBeTruthy();
  expect(screen.getByRole('button').textContent).toBe('Resume workout');
});

test('one started on another device says so', () => {
  card({ draft: { name: 'Leg day', exercises: [] }, elsewhere: true });
  expect(screen.getByText('Workout in progress, from another device')).toBeTruthy();
});

test('with no workouts yet, a ready-made plan comes first when there are no routines', () => {
  card({ any: false, onPlans: vi.fn() });
  expect(screen.getByRole('region', { name: 'Workout' })).toBeTruthy();
  expect(screen.getAllByRole('button').map((b) => b.textContent)).toEqual([
    'Ready-made plans',
    'Start empty workout',
  ]);
});

test('with workouts but no routines, just Start', () => {
  card({ any: true, onPlans: vi.fn() });
  expect(screen.getAllByRole('button').map((b) => b.textContent)).toEqual(['Start workout']);
});
