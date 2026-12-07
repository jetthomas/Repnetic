import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, expect, test, vi } from 'vitest';
import { getFood, getHealth, getWorkouts } from './api';
import HomeScreen from './HomeScreen';
import { flush, queue } from './outbox';

const token = `x.${btoa(JSON.stringify({ sub: '7' }))}.y`;
const workout = (id) => ({ id, name: `Workout ${id}`, date: new Date().toISOString(), sets: 3 });
// A full first page of 200, so there may be older ones; 800 is on both pages, as when one is saved meanwhile
const page1 = Array.from({ length: 200 }, (_, i) => workout(1000 - i));
const page2 = [workout(800), workout(5)];
vi.mock('./api', () => ({
  getWorkouts: vi.fn(),
  getWorkoutDays: vi.fn(() => Promise.resolve([])),
  getWorkout: vi.fn((_t, id) => Promise.resolve({ ...workout(id), exercises: [] })),
  getExercises: vi.fn(() => Promise.resolve([])), // a workout's share card
  getMuscles: vi.fn(() => Promise.resolve([])),
  getHealth: vi.fn(() => Promise.resolve(null)),
  getFood: vi.fn(() => Promise.resolve([])),
}));
// Braces: a function returned from beforeEach would be run as cleanup after each test
beforeEach(() => {
  getWorkouts.mockImplementation((_t, offset) => Promise.resolve(offset ? page2 : page1));
});
const renderHome = () => render(<HomeScreen token={token} showCalories showWorkout plus={false} />);
const count = (text) => screen.queryAllByText(text).length;

test('Show older adds the next page, each workout once', async () => {
  renderHome();
  await screen.findAllByText('Workout 999');
  fireEvent.click(screen.getByRole('button', { name: 'Show older workouts' }));
  await screen.findByText('Workout 5');
  expect(count('Workout 800')).toBe(1);
  expect(getWorkouts).toHaveBeenLastCalledWith(token, 200);
  // Page 2 was short, so there's nothing older
  expect(screen.queryByRole('button', { name: 'Show older workouts' })).toBeNull();
});

test('a failed Show older says why, and the message goes once you leave the home screen', async () => {
  getWorkouts.mockImplementation((_t, offset) =>
    offset ? Promise.reject(new Error('No signal. Try again.')) : Promise.resolve(page1),
  );
  renderHome();
  await screen.findAllByText('Workout 999');
  fireEvent.click(screen.getByRole('button', { name: 'Show older workouts' }));
  expect((await screen.findByRole('alert')).textContent).toBe('No signal. Try again.');
  fireEvent.click(screen.getByRole('button', { name: /^Workout 998/ }));
  fireEvent.click(await screen.findByRole('button', { name: /Back/ }));
  await screen.findAllByText('Workout 999');
  expect(screen.queryByRole('alert')).toBeNull();
});

test("History says so when it can't load", async () => {
  getWorkouts.mockImplementation(() => Promise.reject(new Error("Can't reach the server.")));
  renderHome();
  await waitFor(() =>
    expect(screen.getByRole('alert').textContent).toBe("Can't reach the server."),
  );
});

test('History loads again when a waiting workout uploads', async () => {
  renderHome();
  await screen.findAllByText('Workout 999');
  queue(token, { clientId: 'c1', name: 'Legs', exercises: [] });
  const before = getWorkouts.mock.calls.length;
  await flush(token, () => Promise.resolve()); // it reaches the server
  await waitFor(() => expect(getWorkouts.mock.calls.length).toBeGreaterThan(before));
});

test('the last food logged comes after every other card, for a screen reader as on screen', async () => {
  getHealth.mockResolvedValueOnce({ kcalTarget: 2000 });
  getFood.mockResolvedValueOnce([
    { id: 1, meal: 'breakfast', name: 'Oats', kcal: 300, proteinG: 10, carbsG: 50, fatG: 5 },
  ]);
  const { container } = renderHome();
  await screen.findByText('Oats');
  expect(container.querySelector('.dash').lastElementChild.className).toContain('last-entry');
});

test("today's calories load again when the member comes back to the home screen", async () => {
  renderHome();
  await screen.findAllByText('Workout 999');
  const before = getFood.mock.calls.length;
  fireEvent.click(screen.getByRole('button', { name: /^Workout 998/ }));
  fireEvent.click(await screen.findByRole('button', { name: /Back/ }));
  await waitFor(() => expect(getFood.mock.calls.length).toBe(before + 1));
});
