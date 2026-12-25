import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import * as api from './api';
import ClientsScreen from './ClientsScreen';
import { forgetLoads } from './useLoad';
import { addDays, dayKey } from './week';

// As the API signs them: the app reads whose it is
const token = `x.${btoa(JSON.stringify({ sub: 7 }))}.y`;
vi.mock('./api', async (original) => ({
  ...(await original()),
  getClients: vi.fn(),
  getClientWorkouts: vi.fn(),
  getClientWorkout: vi.fn(),
  getClientFood: vi.fn(),
  getClientWeights: vi.fn(),
  getClientRoutines: vi.fn(),
  getClientTargets: vi.fn(),
  createClientRoutine: vi.fn(() => Promise.resolve()),
  updateClientRoutine: vi.fn(() => Promise.resolve()),
  deleteClientRoutine: vi.fn(() => Promise.resolve()),
  saveClientTargets: vi.fn(() => Promise.resolve()),
  createRoutine: vi.fn(),
  updateRoutine: vi.fn(),
  getRecentExercises: vi.fn(() => Promise.resolve([])),
}));
vi.mock('./exerciseCache', () => ({
  loadLibrary: () =>
    Promise.resolve([
      { id: 1, name: 'Bench press', mine: false, primaryMuscles: ['chest'], secondaryMuscles: [] },
      { id: 2, name: 'Sam’s press', mine: true, primaryMuscles: ['chest'], secondaryMuscles: [] },
    ]),
}));

const today = dayKey(new Date());
const yesterday = addDays(today, -1);
const workout = (id, name, sets = 3) => ({
  id,
  name,
  date: new Date().toISOString(),
  durationSec: 3000,
  sets,
});
const push = {
  id: 5,
  name: 'Push day',
  fromPt: true,
  exercises: [{ exerciseId: 1, name: 'Bench press', sets: 3, reps: 8, weightKg: 80, rir: null }],
};
const pull = { id: 6, name: 'Pull day', fromPt: false, exercises: [] };
const food = (id, meal, name, kcal) => ({
  id,
  meal,
  name,
  kcal,
  proteinG: 10,
  carbsG: 20,
  fatG: 5,
});

beforeEach(() => {
  vi.clearAllMocks();
  forgetLoads();
  window.history.replaceState(null, '');
  api.getClients.mockResolvedValue([
    { id: 9, email: 'b@x.com', name: 'Ben Oka', status: 'active', since: '2026-12-09T00:00:00Z' },
  ]);
  api.getClientWorkouts.mockResolvedValue([1, 2, 3, 4].map((n) => workout(n, `Workout ${n}`)));
  api.getClientWorkout.mockResolvedValue({
    ...workout(1, 'Workout 1', 2),
    exercises: [
      {
        exerciseId: 1,
        name: 'Bench press',
        sets: [
          { weightKg: 40, reps: 10, type: 'warmup' },
          { weightKg: 80, reps: 8, type: null },
        ],
      },
    ],
  });
  api.getClientFood.mockImplementation((_, id, date) =>
    Promise.resolve(date === today ? [food(1, 'lunch', 'Rice', 500)] : []),
  );
  api.getClientWeights.mockResolvedValue([
    { date: yesterday, kg: 83 },
    { date: today, kg: 82 },
  ]);
  api.getClientRoutines.mockResolvedValue([push, pull]);
  api.getClientTargets.mockResolvedValue({
    goal: 'lose',
    kcalTarget: 2000,
    proteinTargetG: null,
    carbsTargetG: null,
    fatTargetG: null,
    weightKg: 82,
  });
});
afterEach(() => window.history.replaceState(null, ''));

const press = (name) => act(async () => fireEvent.click(screen.getByRole('button', { name })));
const back = () => act(async () => window.history.back());
async function openBen(tab) {
  render(<ClientsScreen token={token} />);
  fireEvent.click(await screen.findByRole('button', { name: 'Open Ben Oka' }));
  await screen.findByRole('heading', { name: 'Ben Oka' });
  if (tab) await press(tab);
}
const card = (name) => screen.getByRole('heading', { name }).closest('section');

test('the overview: the latest workouts, today’s food against the target, and the weight trend', async () => {
  await openBen();
  await screen.findByText('Workout 3');
  expect(screen.getByText(/^Your client since .*9/)).toBeTruthy();
  expect(screen.queryByText('Workout 4')).toBeNull();
  await press('Show all workouts');
  expect(screen.getByText('Workout 4')).toBeTruthy();
  expect(within(card('Food')).getByText('1,500').parentElement.textContent).toBe('1,500 kcal left');
  await press('Show what they ate');
  expect(screen.getByText('Rice')).toBeTruthy();
  expect(within(card('Weight')).getByText(/^Down 1 kg since/)).toBeTruthy();
});

test('Prev and Next change the day; there is no day after today', async () => {
  await openBen();
  await screen.findByText('1,500');
  expect(screen.getByRole('button', { name: 'Next day' }).disabled).toBe(true);
  await press('Prev, previous day');
  expect(api.getClientFood).toHaveBeenLastCalledWith(token, 9, yesterday);
  expect(await screen.findByText('Nothing logged on this day.')).toBeTruthy();
  await press('Next day');
  expect(await screen.findByText('1,500')).toBeTruthy();
});

test('no target of their own: what they ate, not a guess at what’s left', async () => {
  // The API leaves out the answers an estimate comes from
  api.getClientTargets.mockResolvedValue({ goal: 'lose', kcalTarget: null, weightKg: 82 });
  await openBen();
  expect((await screen.findByText('500', { selector: 'strong' })).parentElement.textContent).toBe(
    '500 kcal eaten',
  );
  expect(screen.queryByText(/kcal left/)).toBeNull();
});

test('a client with nothing logged', async () => {
  api.getClientWorkouts.mockResolvedValue([]);
  api.getClientFood.mockResolvedValue([]);
  api.getClientWeights.mockResolvedValue([]);
  api.getClientTargets.mockResolvedValue(null);
  await openBen();
  expect(await screen.findByText('Ben hasn’t logged a workout yet.')).toBeTruthy();
  expect(await screen.findByText('Nothing logged on this day.')).toBeTruthy();
  expect(await screen.findByText('Needs two weigh-ins to show a trend.')).toBeTruthy();
});

test('older workouts load a page at a time', async () => {
  api.getClientWorkouts.mockImplementation((_, id, offset = 0) =>
    Promise.resolve(
      offset
        ? [workout(900, 'The first one')]
        : Array.from({ length: 200 }, (_, n) => workout(n + 1, 'W')),
    ),
  );
  await openBen();
  await screen.findByText('Show all workouts');
  await press('Show all workouts');
  await press('Show older workouts');
  expect(api.getClientWorkouts).toHaveBeenLastCalledWith(token, 9, 200);
  expect(screen.getByText('The first one')).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Show older workouts' })).toBeNull();
});

test('a workout opens to look at only, and Back returns to the client', async () => {
  await openBen();
  fireEvent.click(await screen.findByText('Workout 1'));
  await screen.findByRole('heading', { name: 'Workout 1' });
  // The warm-up isn't part of the volume
  expect(screen.getByText('640 kg')).toBeTruthy();
  expect(screen.getAllByRole('button').map((b) => b.textContent)).toEqual(['Back to Ben']);
  await back();
  expect(await screen.findByRole('heading', { name: 'Ben Oka' })).toBeTruthy();
});

test('a new routine goes to the client, without the PT’s own exercises to pick', async () => {
  await openBen('Routines');
  await screen.findByText('Push day');
  expect(screen.getAllByText('From you')).toHaveLength(1);
  await press('New routine');
  expect(screen.getByRole('heading', { name: 'New routine for Ben' })).toBeTruthy();
  fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Arms' } });
  await press('+ Add exercise');
  const picker = screen.getByRole('dialog');
  await within(picker).findByText('Bench press');
  expect(within(picker).queryByText('Sam’s press')).toBeNull();
  await act(async () => fireEvent.click(within(picker).getByText('Bench press')));
  await press('Save routine');
  expect(api.createClientRoutine).toHaveBeenCalledWith(
    token,
    9,
    expect.objectContaining({
      name: 'Arms',
      exercises: [expect.objectContaining({ exerciseId: 1 })],
    }),
  );
  expect(api.createRoutine).not.toHaveBeenCalled();
  expect(await screen.findByText('Saved. Ben has it now.')).toBeTruthy();
});

test('changing a routine saves to the client’s; deleting one asks first', async () => {
  await openBen('Routines');
  await screen.findByText('Push day');
  await press('Edit Push day');
  await press('Save changes');
  expect(api.updateClientRoutine).toHaveBeenCalledWith(
    token,
    9,
    5,
    expect.objectContaining({ name: 'Push day' }),
  );
  expect(api.updateRoutine).not.toHaveBeenCalled();
  await screen.findByRole('button', { name: 'Edit Push day' });
  await waitFor(() => expect(window.history.state.views.clientPart).toBeUndefined());

  await press('Edit Push day');
  await press('Delete routine');
  expect(api.deleteClientRoutine).not.toHaveBeenCalled();
  api.getClientRoutines.mockResolvedValue([pull]);
  await act(async () =>
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete' })),
  );
  expect(api.deleteClientRoutine).toHaveBeenCalledWith(token, 9, 5);
  expect(await screen.findByText('Pull day')).toBeTruthy();
  expect(screen.queryByText('Push day')).toBeNull();
});

test('a delete that fails keeps the routine open and says why', async () => {
  api.deleteClientRoutine.mockRejectedValueOnce(new Error('No signal.'));
  await openBen('Routines');
  await screen.findByText('Push day');
  await press('Edit Push day');
  await press('Delete routine');
  await act(async () =>
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete' })),
  );
  expect(await screen.findByText('No signal.')).toBeTruthy();
  expect(screen.getByLabelText('Name').value).toBe('Push day');
});

test('from the routine editor: a tab closes it, and Back to clients goes all the way', async () => {
  await openBen('Routines');
  await screen.findByText('Push day');
  await press('Edit Push day');
  await press('Targets');
  expect(await screen.findByRole('heading', { name: 'Calorie targets' })).toBeTruthy();
  await waitFor(() => expect(window.history.state.views.client).toEqual({ id: 9, tab: 'targets' }));
  expect(window.history.state.views.clientPart).toBeUndefined();

  await press('Routines');
  await press('Edit Push day');
  await press('Back to clients');
  expect(await screen.findByRole('heading', { name: 'Clients' })).toBeTruthy();
  expect(window.history.state?.views?.client).toBeUndefined();
});

test('macros save as the target; one or two of them, or too few calories, can’t', async () => {
  await openBen('Targets');
  await screen.findByText('Your number for them.');
  expect(screen.getByText(/^Latest weight 82 kg, today\.$/)).toBeTruthy();
  const type = (label, value) =>
    fireEvent.change(screen.getByLabelText(label), { target: { value } });
  const save = () => screen.getByRole('button', { name: 'Save' });
  type('Protein (g)', '180');
  expect(save().disabled).toBe(true);
  type('Carbs (g)', '10');
  type('Fat (g)', '1');
  expect(screen.getByText('The macros must come to 800 to 10,000 calories.')).toBeTruthy();
  expect(save().disabled).toBe(true);
  type('Carbs (g)', '250');
  type('Fat (g)', '70');
  fireEvent.click(screen.getByLabelText('Bulk'));
  type('Daily calories', '');
  await press('Save');
  expect(api.saveClientTargets).toHaveBeenCalledWith(token, 9, {
    goal: 'bulk',
    kcalTarget: null,
    proteinTargetG: 180,
    carbsTargetG: 250,
    fatTargetG: 70,
  });
  expect(await screen.findByText('Saved. Ben sees it on Calories.')).toBeTruthy();
});

test('a client who ended coaching: the page says so, whatever was open', async () => {
  await openBen();
  await screen.findByText('Workout 1');
  api.getClientRoutines.mockRejectedValue(
    Object.assign(new Error('Este cliente ya no está.'), { status: 410 }),
  );
  await press('Routines');
  expect(await screen.findByRole('heading', { name: 'Client not found' })).toBeTruthy();
  expect(api.getClients).toHaveBeenCalledTimes(2);
  await press('Back to clients');
  expect(await screen.findByRole('heading', { name: 'Clients' })).toBeTruthy();
});
