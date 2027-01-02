import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, expect, onTestFinished, test, vi } from 'vitest';
import {
  createRoutine,
  getBest,
  getDraft,
  getExercises,
  getFood,
  getHealth,
  getMuscles,
  getRoutines,
  getWorkoutDays,
  getWorkouts,
  getYear,
  saveHealth,
} from './api';
import seed from '../../exercises.json';
import { newDraft, saveDraft } from './Draft';
import { startDraftSync, stopDraftSync } from './draftSync';
import HomeScreen from './HomeScreen';
import { flush, queue, queueFood } from './outbox';
import { shortDate } from './week';
import { forgetLoads } from './useLoad';

const token = `x.${btoa(JSON.stringify({ sub: '7' }))}.y`;
const workout = (id) => ({ id, name: `Workout ${id}`, date: new Date().toISOString(), sets: 3 });
// A full first page of 200, so there may be older ones; 800 is on both pages, as when one is saved meanwhile
const page1 = Array.from({ length: 200 }, (_, i) => workout(1000 - i));
const page2 = [workout(800), workout(5)];
vi.mock('./api', () => ({
  addFood: vi.fn(), // the outbox sends waiting foods with it
  getDraft: vi.fn(), // the workout in progress on another device
  getWorkouts: vi.fn(),
  getWorkoutDays: vi.fn(() => Promise.resolve([])),
  getYear: vi.fn(() => Promise.resolve({ workouts: [] })),
  getWorkout: vi.fn((_t, id) => Promise.resolve({ ...workout(id), exercises: [] })),
  getExercises: vi.fn(() => Promise.resolve([])), // a workout's share card
  getMuscles: vi.fn(() => Promise.resolve([])),
  getHealth: vi.fn(() => Promise.resolve(null)),
  saveHealth: vi.fn(() => Promise.resolve()),
  getFood: vi.fn(() => Promise.resolve([])),
  getRoutines: vi.fn(() => Promise.resolve([])),
  getBest: vi.fn(() => Promise.resolve({ previous: [] })), // a routine laid out on Start
  createRoutine: vi.fn(() => Promise.resolve()), // a ready-made plan added
}));
// Braces: a function returned from beforeEach would be run as cleanup after each test
beforeEach(() => {
  getWorkouts.mockImplementation((_t, offset) => Promise.resolve(offset ? page2 : page1));
});
const renderHome = () => render(<HomeScreen token={token} showCalories showWorkout plus={false} />);
// A member with nothing yet opens on the set-up (FirstDay.jsx)
const later = async () =>
  fireEvent.click((await screen.findAllByRole('button', { name: 'Do this later' }))[0]);
const count = (text) => screen.queryAllByText(text).length;

test('History shows the latest 5, then Show all and Show older', async () => {
  renderHome();
  const history = await screen.findByRole('region', { name: 'History' });
  const rows = () => within(history).getAllByRole('button', { name: /^Workout / });
  expect(rows().map((r) => r.textContent.match(/^Workout \d+/)[0])).toEqual([
    'Workout 1000',
    'Workout 999',
    'Workout 998',
    'Workout 997',
    'Workout 996',
  ]);
  expect(screen.queryByRole('button', { name: 'Show older workouts' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Show all workouts' }));
  expect(rows()).toHaveLength(200);
  fireEvent.click(screen.getByRole('button', { name: 'Show older workouts' }));
  await screen.findByText('Workout 5');
  expect(count('Workout 800')).toBe(1);
  expect(getWorkouts).toHaveBeenLastCalledWith(token, 200);
  // Page 2 was short, so there's nothing older
  expect(screen.queryByRole('button', { name: 'Show older workouts' })).toBeNull();
});

test('near the end of History, older workouts load by themselves', async () => {
  let near;
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      constructor(tell) {
        near = () => tell([{ isIntersecting: true }]);
      }
      observe() {}
      disconnect() {}
    },
  );
  onTestFinished(() => vi.unstubAllGlobals());
  renderHome();
  fireEvent.click(await screen.findByRole('button', { name: 'Show all workouts' }));
  await act(async () => near());
  expect(getWorkouts).toHaveBeenLastCalledWith(token, 200);
  expect(count('Workout 5')).toBe(1);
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
  expect(within(history).getByText('18 sets in 1 h 6 min')).toBeTruthy();
  expect(within(history).getByText('1 set')).toBeTruthy();
  expect(screen.getByRole('heading', { level: 1, name: 'Dashboard' }).className).toBe(
    'visually-hidden',
  );
});

test('the calendar keeps the latest workouts under it until a day is picked', async () => {
  const old = new Date();
  old.setDate(old.getDate() - 400);
  getWorkouts.mockResolvedValue([workout(2), { ...workout(1), date: old.toISOString() }]);
  getWorkoutDays.mockResolvedValueOnce([new Date().toISOString()]);
  renderHome();
  const history = await screen.findByRole('region', { name: 'History' });
  const rows = () => within(history).getAllByRole('button', { name: /^Workout / }).length;
  fireEvent.click(within(history).getByRole('button', { name: 'Calendar' }));
  expect(rows()).toBe(2);
  fireEvent.click(within(history).getByRole('button', { name: /, trained$/ }));
  expect(rows(), "only that day's").toBe(1);
  fireEvent.click(within(history).getByRole('button', { name: 'Close calendar' }));
  expect(rows()).toBe(2);
});

test('the last 7 days card: left out for a new member and with the Workout tab off', async () => {
  const recap = () => screen.queryByRole('region', { name: 'Last 7 days' });
  getWorkouts.mockResolvedValue([workout(1), workout(2)]);
  renderHome();
  expect(await screen.findByRole('region', { name: 'Last 7 days' })).toBeTruthy();
  cleanup();

  render(<HomeScreen token={token} showCalories plus={false} />);
  await screen.findByRole('region', { name: 'History' });
  expect(recap()).toBeNull();
  cleanup();

  localStorage.clear(); // or it remembers the workouts above
  getWorkouts.mockResolvedValue([]);
  renderHome();
  await later();
  await screen.findByRole('button', { name: /plan/i });
  expect(recap()).toBeNull();
});

test('the last 7 days card shades the muscles, says their sets to a screen reader, and can try again', async () => {
  getWorkouts.mockResolvedValue([workout(1)]);
  getMuscles.mockRejectedValueOnce(new Error('500'));
  renderHome();
  const recap = await screen.findByRole('region', { name: 'Last 7 days' });
  await within(recap).findByText("Your muscles couldn't load.");
  expect(within(recap).getByText('Workouts'), 'the figures still show').toBeTruthy();
  getMuscles.mockResolvedValueOnce([
    { muscle: 'biceps', sets: 5 },
    { muscle: 'chest', sets: 10 },
  ]);
  fireEvent.click(within(recap).getByRole('button', { name: 'Try again' }));
  await within(recap).findByText('Sets for each muscle: chest 10, biceps 5.');
  const heats = [...recap.querySelectorAll('.muscle-heat')].map((p) =>
    p.style.getPropertyValue('--heat'),
  );
  expect([...new Set(heats)].sort(), '10 sets in a week is the reddest').toEqual([
    '0%',
    '100%',
    '70%',
  ]);
});

test('a quiet week says so, with no body to look at', async () => {
  const old = { ...workout(1), date: '2026-01-05T09:00:00' };
  getWorkouts.mockResolvedValue([old]);
  renderHome();
  const recap = await screen.findByRole('region', { name: 'Last 7 days' });
  expect(within(recap).getByText('No workouts in the last 7 days.')).toBeTruthy();
  expect(recap.querySelector('svg')).toBeNull();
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
  expect(
    screen.getAllByRole('button', { name: 'Start workout' }),
    "one Start on the screen: the plain Start isn't there too",
  ).toHaveLength(1);
  fireEvent.click(start());
  expect((await screen.findByLabelText('Workout name')).value).toBe('Pull');
  expect(screen.getAllByText('Bench Press').length).toBeGreaterThan(0);
});

test('in December Your 2026 comes under Up next, so a small phone shows Start workout', async () => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 11, 15, 12) });
  onTestFinished(() => vi.useRealTimers());
  getYear.mockResolvedValueOnce({
    workouts: [2, 3, 4, 5, 6].map((d) => new Date(2026, 2, d, 12).toISOString()),
    records: [],
    lifts: [],
  });
  getRoutines.mockResolvedValueOnce(routines);
  getWorkouts.mockResolvedValue(done);
  renderHome();
  const start = await screen.findByRole('button', { name: 'Start workout' });
  const year = await screen.findByRole('button', { name: /^Your 2026/, disabled: false });
  expect(start.compareDocumentPosition(year)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
});

test('with Plus the top says the weight to try on the first exercise', async () => {
  getRoutines.mockResolvedValueOnce(routines);
  getWorkouts.mockResolvedValue(done);
  getBest.mockResolvedValueOnce({ previous: [], next: { up: true, topKg: 60 } });
  render(<HomeScreen token={token} showCalories showWorkout plus />);
  await screen.findByText('Bench Press, 62.5 kg');
  expect(screen.getByText('Up from last time: you hit every rep.')).toBeTruthy();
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

test("Up next keeps its place until another device's workout is looked up, then shows that", async () => {
  getRoutines.mockResolvedValueOnce(routines);
  let answer;
  getDraft.mockReturnValueOnce(new Promise((r) => (answer = r)));
  const stop = startDraftSync(token);
  renderHome();
  await screen.findAllByText('Workout 999');
  expect(top()).toBe('none');
  const body = JSON.stringify({ ...newDraft(), clientId: 'c9', name: 'Leg day' });
  await act(async () => answer({ draft: { clientId: 'c9', version: 1, body } }));
  expect(screen.getByRole('region', { name: 'Leg day' }).textContent).toContain(
    'Workout in progress, from another device',
  );
  stop();
  stopDraftSync();
  localStorage.clear();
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

  // Resume takes its place: the way back to it, not a second Start
  saveDraft('7', { ...newDraft(), name: 'Leg day' });
  getRoutines.mockResolvedValueOnce(routines);
  renderHome();
  await screen.findAllByText('Workout 999');
  await waitFor(() => expect(getRoutines).toHaveBeenCalledTimes(3));
  expect(top()).toBe('none');
  expect(screen.getByRole('heading', { name: 'Leg day' })).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Resume workout' })).toBeTruthy();
});

test('a workout in progress can be resumed even when History fails to load', async () => {
  saveDraft('7', newDraft());
  getWorkouts.mockRejectedValue(new Error("Can't reach the server."));
  renderHome();
  await screen.findByRole('alert');
  fireEvent.click(screen.getByRole('button', { name: 'Resume workout' }));
  expect(await screen.findByLabelText('Workout name')).toBeTruthy();
});

test("a routine not in History's first page isn't called never done", async () => {
  const legs = [{ id: 3, name: 'Legs', exercises: [bench] }];
  getRoutines.mockResolvedValueOnce(legs);
  renderHome(); // page1 is a full 200, so there may be older workouts
  await screen.findByRole('button', { name: 'Start workout' });
  expect(top()).toBe('Legs');
  expect(screen.queryByText(/Last done|Not done|Not in your/)).toBeNull();
});

test('Your week has the streak, and says when there is none yet', async () => {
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

  localStorage.clear();
  getWorkouts.mockResolvedValue([]);
  renderHome(); // never trained
  await later();
  expect(await screen.findByText('No streak yet')).toBeTruthy();
});

test('a Start still loading is dropped once the member opens something else', async () => {
  getRoutines.mockResolvedValueOnce(routines);
  getWorkouts.mockResolvedValue(done);
  let arrive;
  getBest.mockReturnValue(new Promise((r) => (arrive = r)));
  onTestFinished(() => getBest.mockResolvedValue({ previous: [] }));
  renderHome();
  await screen.findByRole('button', { name: 'Start workout' });
  fireEvent.click(start());
  fireEvent.click(screen.getByRole('button', { name: /^pull/ })); // a History row
  await screen.findByRole('button', { name: /Back/ });
  await act(async () => arrive({ previous: [] }));
  expect(screen.queryByLabelText('Workout name')).toBeNull();
  expect(screen.getByRole('button', { name: /Back/ })).toBeTruthy();
});

// The whole exercise library, for the plans; the set-up and the plans sheet each load it
function withLibrary() {
  getExercises.mockResolvedValue(seed.map((e, i) => ({ ...e, id: i + 1, secondaryMuscles: [] })));
  onTestFinished(() => getExercises.mockResolvedValue([]));
}

test('a new member can add a ready-made plan from the Workout card, and its first routine goes to the top', async () => {
  getWorkouts.mockResolvedValue([]);
  withLibrary();
  renderHome();
  await later();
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

test('a new member sets up a plan and a calorie target, and is shown it only once', async () => {
  localStorage.clear();
  window.history.replaceState(null, '');
  getWorkouts.mockResolvedValue([]);
  getHealth.mockResolvedValue({ birthDate: '1998-05-14' });
  onTestFinished(() => getHealth.mockResolvedValue(null));
  withLibrary();
  createRoutine.mockClear();
  renderHome();
  await screen.findByRole('heading', { name: 'What do you want to do?' });
  const next = () => fireEvent.click(screen.getByRole('button', { name: 'Next' }));
  fireEvent.click(screen.getByLabelText(/^Get stronger/));
  next();
  fireEvent.click(screen.getByLabelText('4'));
  expect(await screen.findByText('Upper body, Lower body')).toBeTruthy();
  next();
  fireEvent.change(screen.getByLabelText('Weight (kg)'), { target: { value: '70' } });
  fireEvent.change(screen.getByLabelText('Height (cm)'), { target: { value: '170' } });
  next();
  expect(screen.getByText('4 days a week, 3 to 5 sets of 5 to 8')).toBeTruthy();
  // The second routine fails: trying again adds only that one
  createRoutine.mockResolvedValueOnce().mockRejectedValueOnce(new Error('No signal.'));
  const go = () => fireEvent.click(screen.getByRole('button', { name: 'Start with this plan' }));
  go();
  expect(await screen.findByText('No signal.')).toBeTruthy();
  getRoutines.mockResolvedValueOnce([{ id: 1, name: 'Upper body', exercises: [bench] }]);
  go();
  await waitFor(() => expect(top()).toBe('Upper body'));
  expect(createRoutine.mock.calls.map(([, r]) => r.name)).toEqual([
    'Upper body',
    'Lower body',
    'Lower body',
  ]);
  expect(saveHealth.mock.calls[0][1]).toMatchObject({
    goal: 'maintain',
    birthDate: '1998-05-14',
    weightKg: 70,
    activity: 3,
  });
  cleanup();
  // Everything deleted since: still not asked again
  renderHome();
  expect(await screen.findByRole('button', { name: 'Ready-made plans' })).toBeTruthy();
});

test('a new member never sees the dashboard first, and its place is held as it was from then on', async () => {
  localStorage.clear();
  forgetLoads();
  window.history.replaceState(null, '');
  getWorkouts.mockResolvedValue([]);
  const { container } = renderHome();
  expect(container.querySelector('.undecided'), 'the logo').toBeTruthy();
  expect(screen.queryByText('Up next')).toBeNull();
  await later();
  await screen.findByRole('button', { name: 'Ready-made plans' });
  cleanup();

  forgetLoads(); // a reload
  renderHome();
  expect(screen.queryByText('Up next')).toBeNull();
  expect(screen.queryByRole('region', { name: 'Last 7 days' })).toBeNull();
  expect(screen.getByRole('button', { name: 'Ready-made plans' }).disabled).toBe(true);
  expect(screen.getByRole('button', { name: 'Set up calories' })).toBeTruthy();
  await waitFor(() =>
    expect(screen.getByRole('button', { name: 'Ready-made plans' }).disabled).toBe(false),
  );
});

test('every opening question can be skipped: the usual plan, and no calorie target', async () => {
  localStorage.clear();
  forgetLoads();
  window.history.replaceState(null, '');
  getWorkouts.mockResolvedValue([]);
  withLibrary();
  createRoutine.mockClear();
  saveHealth.mockClear();
  renderHome();
  await screen.findByRole('heading', { name: 'What do you want to do?' });
  const skip = () => fireEvent.click(screen.getByRole('button', { name: 'Skip this step' }));
  fireEvent.click(screen.getByLabelText(/^Lose fat/)); // then changes their mind
  skip();
  fireEvent.click(screen.getByLabelText('4'));
  skip();
  await screen.findByRole('heading', { name: 'About you' });
  skip();
  expect(await screen.findByText('3 days a week, 3 to 4 sets of 8 to 12')).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Skip this step' })).toBeNull();
  fireEvent.click(await screen.findByRole('button', { name: 'Start with this plan' }));
  await waitFor(() => expect(createRoutine).toHaveBeenCalledTimes(3));
  expect(saveHealth).not.toHaveBeenCalled();
});

test('Do this later is at the top and the bottom of every opening page', async () => {
  localStorage.clear();
  forgetLoads();
  window.history.replaceState(null, '');
  getWorkouts.mockResolvedValue([]);
  withLibrary();
  renderHome();
  const laters = () => screen.getAllByRole('button', { name: 'Do this later' });
  for (const title of ['What do you want to do?', 'How do you train?', 'About you']) {
    await screen.findByRole('heading', { name: title });
    expect(laters()).toHaveLength(2);
    fireEvent.click(screen.getByRole('button', { name: 'Skip this step' }));
  }
  await screen.findByRole('heading', { name: 'Your plan is ready' });
  expect(laters()).toHaveLength(2);
  fireEvent.click(laters()[1]);
  expect(await screen.findByRole('button', { name: 'Ready-made plans' })).toBeTruthy();
});

test('after a plan fails partway, the plans sheet counts the routines already added against the 3', async () => {
  getWorkouts.mockResolvedValue([]);
  withLibrary();
  renderHome();
  await later();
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
  fireEvent.click(await screen.findByRole('button', { name: /^Workout 1/ }));
  await screen.findByRole('button', { name: 'Do this again' });
  unmount(); // a reload
  renderHome();
  await screen.findByRole('button', { name: 'Do this again' });
  act(() => window.history.back());
  await screen.findByRole('button', { name: /^Workout 1/ });
});

test('a workout thrown away is gone from history: Forward shows the dashboard, not a new empty workout', async () => {
  getWorkouts.mockResolvedValue([workout(1)]);
  renderHome();
  fireEvent.click(await screen.findByRole('button', { name: 'Start workout' }));
  await screen.findByLabelText('Workout name');
  fireEvent.click(screen.getByRole('button', { name: 'Discard workout' }));
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Discard' }));
  await screen.findByRole('button', { name: /^Workout 1/ });
  await waitFor(() => expect(window.history.state?.views?.dash).toBeUndefined());
  act(() => window.history.forward());
  await waitFor(() => expect(window.history.state?.views?.dash).toBe('active'));
  expect(screen.queryByLabelText('Workout name')).toBeNull();
  expect(screen.getByRole('button', { name: /^Workout 1/ })).toBeTruthy();
});
