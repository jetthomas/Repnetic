import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, expect, test, vi } from 'vitest';
import {
  createRoutine,
  getBest,
  getExercises,
  getFood,
  getLastSets,
  getRoutines,
  getWorkoutDays,
  getWorkouts,
} from './api';
import seed from '../../exercises.json';
import { newDraft, saveDraft } from './Draft';
import HomeScreen from './HomeScreen';
import { flush, queue, queueFood } from './outbox';
import { shortDate } from './week';

const token = `x.${btoa(JSON.stringify({ sub: '7' }))}.y`;
const workout = (id) => ({ id, name: `Workout ${id}`, date: new Date().toISOString(), sets: 3 });
// A full first page of 200, so there may be older ones; 800 is on both pages, as when one is saved meanwhile
const page1 = Array.from({ length: 200 }, (_, i) => workout(1000 - i));
const page2 = [workout(800), workout(5)];
vi.mock('./api', () => ({
  addFood: vi.fn(), // the outbox sends waiting foods with it
  getWorkouts: vi.fn(),
  getWorkoutDays: vi.fn(() => Promise.resolve([])),
  getWorkout: vi.fn((_t, id) => Promise.resolve({ ...workout(id), exercises: [] })),
  getExercises: vi.fn(() => Promise.resolve([])), // a workout's share card
  getMuscles: vi.fn(() => Promise.resolve([])),
  getHealth: vi.fn(() => Promise.resolve(null)),
  getFood: vi.fn(() => Promise.resolve([])),
  getRoutines: vi.fn(() => Promise.resolve([])),
  getBest: vi.fn(() => Promise.resolve({})),
  getLastSets: vi.fn(() => Promise.resolve([])), // a routine laid out on Start
  createRoutine: vi.fn(() => Promise.resolve()), // a ready-made plan added
}));
// Braces: a function returned from beforeEach would be run as cleanup after each test
beforeEach(() => {
  getWorkouts.mockImplementation((_t, offset) => Promise.resolve(offset ? page2 : page1));
});
const renderHome = () => render(<HomeScreen token={token} showCalories showWorkout plus={false} />);
const count = (text) => screen.queryAllByText(text).length;

test('History shows the latest 5 below the Last workout card, then Show all and Show older', async () => {
  renderHome();
  const history = await screen.findByRole('region', { name: 'History' });
  const rows = () => within(history).getAllByRole('button', { name: /^Workout / });
  expect(
    rows().map((r) => r.textContent.match(/^Workout \d+/)[0]),
    'the newest is on the Last workout card, not repeated',
  ).toEqual(['Workout 999', 'Workout 998', 'Workout 997', 'Workout 996', 'Workout 995']);
  expect(screen.queryByRole('button', { name: 'Show older workouts' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Show all workouts' }));
  expect(rows()).toHaveLength(199);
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
  fireEvent.click(screen.getByRole('button', { name: 'Show all workouts' }));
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

test("today's calories load again when a food logged with no signal uploads", async () => {
  renderHome();
  await screen.findAllByText('Workout 999');
  localStorage.setItem('user-id', '7');
  queueFood(null, { date: '2026-12-13', meal: 'lunch', name: 'Oats', kcal: 300 });
  const before = getFood.mock.calls.length;
  const sent = () => Promise.resolve(); // it reaches the server
  await flush(token, sent, sent);
  await waitFor(() => expect(getFood.mock.calls.length).toBeGreaterThan(before));
});

test("today's calories load again when the member comes back to the home screen", async () => {
  renderHome();
  await screen.findAllByText('Workout 999');
  const before = getFood.mock.calls.length;
  fireEvent.click(screen.getByRole('button', { name: /^Workout 998/ }));
  fireEvent.click(await screen.findByRole('button', { name: /Back/ }));
  await waitFor(() => expect(getFood.mock.calls.length).toBe(before + 1));
});

test('a History row says its sets and time as a phrase; the page title is for screen readers only', async () => {
  getWorkouts.mockResolvedValue([
    workout(3),
    { ...workout(2), durationSec: 3960, sets: 18 },
    { ...workout(1), sets: 1 },
  ]);
  renderHome();
  const history = await screen.findByRole('region', { name: 'History' });
  expect(within(history).getByText('18 sets in 66 min')).toBeTruthy();
  expect(within(history).getByText('1 set')).toBeTruthy();
  expect(screen.getByRole('heading', { level: 1, name: 'Dashboard' }).className).toBe(
    'visually-hidden',
  );
});

test('with only one workout, History is left out: the Last workout card has it', async () => {
  getWorkouts.mockResolvedValue([workout(1)]);
  renderHome();
  await screen.findByRole('button', { name: 'View workout' });
  expect(screen.queryByRole('region', { name: 'History' })).toBeNull();
});

test('the last 7 days card: left out for a new member and with the Workout tab off', async () => {
  const recap = () => screen.queryByRole('region', { name: 'Training, last 7 days' });
  getWorkouts.mockResolvedValue([workout(1), workout(2)]);
  renderHome();
  expect(await screen.findByRole('region', { name: 'Training, last 7 days' })).toBeTruthy();
  cleanup();

  render(<HomeScreen token={token} showCalories plus={false} />);
  await screen.findByRole('region', { name: 'History' });
  expect(recap()).toBeNull();
  cleanup();

  getWorkouts.mockResolvedValue([]);
  renderHome();
  await screen.findByRole('button', { name: /plan/i });
  expect(recap()).toBeNull();
});

// Two routines, each done before: Pull's last time is the older one
const bench = { exerciseId: 4, name: 'Bench Press', equipment: 'barbell', sets: 3, reps: 5 };
const routines = [
  { id: 1, name: 'Push', exercises: [bench] },
  { id: 2, name: 'Pull', exercises: [bench] },
];
const done = [
  { id: 2, name: 'Push', date: '2026-12-07T09:00:00', sets: 3 },
  { id: 1, name: 'pull ', date: '2026-12-01T09:00:00', sets: 3 },
];
// The Up next card's routine, or 'none' when there's no Up next
const top = () => document.querySelector('#next-title')?.textContent ?? 'none';
const start = () => screen.getByRole('button', { name: 'Start workout', description: /./ });

test('the top is the routine done longest ago, and Start opens it as a workout', async () => {
  getRoutines.mockResolvedValueOnce(routines);
  getWorkouts.mockResolvedValue(done);
  renderHome();
  await screen.findByRole('button', { name: 'Start workout' });
  expect(top()).toBe('Pull');
  expect(start(), 'the routine is told with its Start').toBeTruthy();
  expect(screen.getByText(`Last done ${shortDate(done[1].date)}`)).toBeTruthy();
  expect(getBest, 'the weight to try is for Plus').not.toHaveBeenCalled();
  expect(
    screen.getAllByRole('button', { name: 'Start workout' }),
    "one Start on the screen: the Workout card doesn't add its own",
  ).toHaveLength(1);
  expect(screen.getByRole('button', { name: 'View workout' })).toBeTruthy();
  fireEvent.click(start());
  expect((await screen.findByLabelText('Workout name')).value).toBe('Pull');
  expect(screen.getAllByText('Bench Press').length).toBeGreaterThan(0);
});

test('with Plus the top says the weight to try on the first exercise', async () => {
  getRoutines.mockResolvedValueOnce(routines);
  getWorkouts.mockResolvedValue(done);
  getBest.mockResolvedValueOnce({ next: { up: true, topKg: 60 } });
  render(<HomeScreen token={token} showCalories showWorkout plus />);
  await screen.findByText('Try 62.5 kg on Bench Press: you hit every rep last time.');
  expect(getBest).toHaveBeenCalledWith(token, 4, 5);
});

test('Pick another routine opens the Workout tab', async () => {
  getRoutines.mockResolvedValueOnce(routines);
  getWorkouts.mockResolvedValue(done);
  const onOpenWorkout = vi.fn();
  render(<HomeScreen token={token} showWorkout plus={false} onOpenWorkout={onOpenWorkout} />);
  fireEvent.click(await screen.findByRole('button', { name: 'Pick another routine' }));
  expect(onOpenWorkout).toHaveBeenCalled();
});

test('no Up next with no routines, when they fail to load, or during a workout', async () => {
  renderHome();
  await screen.findAllByText('Workout 999');
  expect(top()).toBe('none');
  expect(
    screen.getByRole('button', { name: 'Start workout' }).className,
    "the Workout card's Start is red, as every Start is",
  ).toContain('filled red');
  cleanup();

  getRoutines.mockRejectedValueOnce(new Error('No signal. Try again.'));
  renderHome();
  await screen.findAllByText('Workout 999');
  expect(top()).toBe('none');
  cleanup();

  // Resume on the Workout card is the way back to it, not a second Start
  saveDraft('7', newDraft());
  getRoutines.mockResolvedValueOnce(routines);
  renderHome();
  await screen.findAllByText('Workout 999');
  await waitFor(() => expect(getRoutines).toHaveBeenCalledTimes(3));
  expect(top()).toBe('none');
  expect(screen.getByRole('button', { name: 'Resume workout' })).toBeTruthy();
});

test("a routine not in History's first page isn't called never done", async () => {
  const legs = [{ id: 3, name: 'Legs', exercises: [bench] }];
  getRoutines.mockResolvedValueOnce(legs);
  renderHome(); // page1 is a full 200, so there may be older workouts
  await screen.findByRole('button', { name: 'Start workout' });
  expect(top()).toBe('Legs');
  expect(screen.queryByText(/Last done|Not done|Not in your/)).toBeNull();
});

test('Your week has the streak in a small pill, and says when there is none yet', async () => {
  getWorkoutDays.mockResolvedValueOnce([new Date().toISOString()]);
  renderHome();
  expect(await screen.findByText('1 week streak')).toBeTruthy();
  expect(screen.queryByText(/to keep your streak/), 'trained this week').toBeNull();
  cleanup();

  // Last week only: the streak still counts, and this week keeps it going
  const lastWeek = new Date();
  lastWeek.setDate(lastWeek.getDate() - 7);
  getWorkoutDays.mockResolvedValueOnce([lastWeek.toISOString()]);
  renderHome();
  expect(await screen.findByText('1 week streak')).toBeTruthy();
  expect(screen.getByText('Train this week to keep your streak.')).toBeTruthy();
  cleanup();

  renderHome(); // workouts, but none on a workout day: the streak ended
  await screen.findAllByText('Workout 999');
  expect(await screen.findByText('Start a new streak')).toBeTruthy();
  cleanup();

  getWorkouts.mockResolvedValue([]);
  renderHome(); // never trained
  expect(await screen.findByText('No streak yet')).toBeTruthy();
});

test('a Start still loading is dropped once the member opens something else', async () => {
  getRoutines.mockResolvedValueOnce(routines);
  getWorkouts.mockResolvedValue(done);
  let arrive;
  getLastSets.mockReturnValueOnce(new Promise((r) => (arrive = r)));
  renderHome();
  await screen.findByRole('button', { name: 'Start workout' });
  fireEvent.click(start());
  fireEvent.click(screen.getByRole('button', { name: /^pull/ })); // a History row
  await screen.findByRole('button', { name: /Back/ });
  await act(async () => arrive([]));
  expect(screen.queryByLabelText('Workout name')).toBeNull();
  expect(screen.getByRole('button', { name: /Back/ })).toBeTruthy();
});

test('a new member can add a ready-made plan from the Workout card, and its first routine goes to the top', async () => {
  getWorkouts.mockResolvedValue([]);
  getExercises.mockResolvedValueOnce(
    seed.map((e, i) => ({ ...e, id: i + 1, secondaryMuscles: [] })),
  );
  renderHome();
  fireEvent.click(await screen.findByRole('button', { name: 'Ready-made plans' }));
  getRoutines.mockResolvedValueOnce([{ id: 1, name: 'Full body A', exercises: [bench] }]);
  fireEvent.click(await screen.findByRole('button', { name: /^Add these/ }));
  await waitFor(() => expect(top()).toBe('Full body A'));
  expect(createRoutine).toHaveBeenCalled();
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(
    screen.queryByRole('button', { name: 'Ready-made plans' }),
    'only with no routines',
  ).toBeNull();
});

test('after a plan fails partway, the plans sheet counts the routines already added against the 3', async () => {
  getWorkouts.mockResolvedValue([]);
  getExercises.mockResolvedValueOnce(
    seed.map((e, i) => ({ ...e, id: i + 1, secondaryMuscles: [] })),
  );
  renderHome();
  fireEvent.click(await screen.findByRole('button', { name: 'Ready-made plans' }));
  // The first of the two is made, then the signal goes
  createRoutine.mockResolvedValueOnce().mockRejectedValueOnce(new Error('No signal. Try again.'));
  getRoutines.mockResolvedValueOnce([{ id: 1, name: 'Full body A', exercises: [bench] }]);
  fireEvent.click(await screen.findByRole('button', { name: 'Add these 2 routines' }));
  expect(await screen.findByText('No signal. Try again.')).toBeTruthy();
  await waitFor(() => expect(getRoutines).toHaveBeenCalledTimes(2));
  fireEvent.click(screen.getByLabelText('3 days'));
  expect(await screen.findByText(/delete 1 of yours first/)).toBeTruthy();
  expect(screen.queryByRole('button', { name: /^Add these/ })).toBeNull();
});

test('a workout opened from the dashboard: Back returns to the dashboard, and a reload keeps it open', async () => {
  getWorkouts.mockResolvedValue([workout(1)]);
  const { unmount } = renderHome();
  fireEvent.click(await screen.findByRole('button', { name: 'View workout' }));
  await screen.findByRole('button', { name: 'Do this again' });
  unmount(); // a reload
  renderHome();
  await screen.findByRole('button', { name: 'Do this again' });
  act(() => window.history.back());
  await screen.findByRole('button', { name: 'View workout' });
});

test('a workout thrown away is gone from history: Forward shows the dashboard, not a new empty workout', async () => {
  getWorkouts.mockResolvedValue([workout(1)]);
  renderHome();
  fireEvent.click(await screen.findByRole('button', { name: 'Start workout' }));
  await screen.findByLabelText('Workout name');
  fireEvent.click(screen.getByRole('button', { name: 'Discard workout' }));
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Discard' }));
  await screen.findByRole('button', { name: 'View workout' });
  await waitFor(() => expect(window.history.state?.views?.dash).toBeUndefined());
  act(() => window.history.forward());
  await waitFor(() => expect(window.history.state?.views?.dash).toBe('active'));
  expect(screen.queryByLabelText('Workout name')).toBeNull();
  expect(screen.getByRole('button', { name: 'View workout' })).toBeTruthy();
});
