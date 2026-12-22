import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, expect, test, vi } from 'vitest';
import { createRoutine, deleteRoutine, getRoutines, updateRoutine } from './api';
import { plannedDraft } from './Draft';
import RoutineList from './RoutineList';

const token = `x.${btoa(JSON.stringify({ sub: '7' }))}.y`;
// A slice of the real library (exercises.json): enough for a push day
const exercise = (id, name, primary) => ({
  id,
  name,
  equipment: null,
  primaryMuscles: [primary],
  secondaryMuscles: [],
  mine: false,
});
const library = [
  exercise(1, 'Barbell Bench Press - Medium Grip', 'chest'),
  exercise(2, 'Barbell Incline Bench Press - Medium Grip', 'chest'),
  exercise(3, 'Dumbbell Shoulder Press', 'shoulders'),
  exercise(4, 'Triceps Pushdown', 'triceps'),
  exercise(5, 'Side Lateral Raise', 'shoulders'),
  exercise(6, 'Barbell Squat', 'quadriceps'),
];
vi.mock('./api', () => ({
  getRoutines: vi.fn(),
  getExercises: vi.fn(),
  createRoutine: vi.fn(() => Promise.resolve()),
  updateRoutine: vi.fn(() => Promise.resolve()),
  deleteRoutine: vi.fn(),
  getRecentExercises: vi.fn(() => Promise.resolve([])),
}));
// Last time's numbers are fetched for a start; here the test says when they arrive
vi.mock('./Draft', async (importOriginal) => ({
  ...(await importOriginal()),
  plannedDraft: vi.fn(),
}));
beforeEach(async () => {
  const { getExercises } = await import('./api');
  getExercises.mockResolvedValue(library);
  getRoutines.mockResolvedValue([]);
});

const tap = (name) => fireEvent.click(screen.getByRole('button', { name }));
const type = (label, value) => fireEvent.change(label, { target: { value } });
const row = (name) => screen.getByText(name, { selector: '.routine-item .row-text' }).parentElement;

test('a new routine saves every exercise added, with its targets, then shows in the list', async () => {
  render(<RoutineList token={token} plus onStart={vi.fn()} />);
  fireEvent.click(await screen.findByRole('button', { name: 'New routine' }));
  type(screen.getByLabelText('Name'), 'Push A');
  for (const name of ['Barbell Bench Press - Medium Grip', 'Triceps Pushdown']) {
    tap('+ Add exercise');
    fireEvent.click(await screen.findByText(name, { selector: '.exercise-list .row-text' }));
  }
  const bench = within(row('Barbell Bench Press - Medium Grip'));
  type(bench.getByLabelText('Sets'), '4');
  type(bench.getByLabelText('Reps'), '8');
  type(bench.getByLabelText('kg'), '82,5');
  getRoutines.mockResolvedValue([
    {
      id: 9,
      name: 'Push A',
      exercises: [
        { exerciseId: 1, name: 'Barbell Bench Press - Medium Grip', sets: 4 },
        { exerciseId: 4, name: 'Triceps Pushdown', sets: 3 },
      ],
    },
  ]);
  tap('Save routine');
  await waitFor(() => expect(createRoutine).toHaveBeenCalled());
  expect(createRoutine).toHaveBeenCalledWith(token, {
    name: 'Push A',
    exercises: [
      { exerciseId: 1, sets: 4, reps: 8, weightKg: 82.5, rir: null, supersetWithNext: false },
      { exerciseId: 4, sets: 3, reps: null, weightKg: null, rir: null, supersetWithNext: false },
    ],
  });
  // Back on the list, loaded again with the new routine in it
  expect(
    await screen.findByText('Barbell Bench Press - Medium Grip, Triceps Pushdown'),
  ).toBeTruthy();
});

test('editing keeps every target as it was, an exact weight included', async () => {
  localStorage.setItem('weight-unit', 'lb'); // 61.235 kg shows as 135 lb
  const saved = {
    exerciseId: 1,
    sets: 5,
    reps: 5,
    weightKg: 61.235,
    rir: 1,
    supersetWithNext: true,
  };
  getRoutines.mockResolvedValue([
    {
      id: 9,
      name: 'Push A',
      exercises: [
        { ...saved, name: 'Barbell Bench Press - Medium Grip' },
        { exerciseId: 4, name: 'Triceps Pushdown', sets: 3, supersetWithNext: false },
      ],
    },
  ]);
  render(<RoutineList token={token} plus onStart={vi.fn()} />);
  fireEvent.click(await screen.findByRole('button', { name: 'Edit Push A' }));
  expect(within(row('Barbell Bench Press - Medium Grip')).getByLabelText('lb').value).toBe('135');
  tap('Save changes');
  await waitFor(() => expect(updateRoutine).toHaveBeenCalled());
  expect(updateRoutine).toHaveBeenCalledWith(token, 9, {
    name: 'Push A',
    exercises: [
      saved,
      { exerciseId: 4, sets: 3, reps: null, weightKg: null, rir: null, supersetWithNext: false },
    ],
  });
});

test('a bench press brings push day suggestions; tapping one adds it, and the next takes its place', async () => {
  render(<RoutineList token={token} plus onStart={vi.fn()} />);
  fireEvent.click(await screen.findByRole('button', { name: 'New routine' }));
  expect(screen.queryByText(/^Suggested/)).toBeNull(); // nothing to go on yet
  tap('+ Add exercise');
  fireEvent.click(
    await screen.findByText('Barbell Bench Press - Medium Grip', {
      selector: '.exercise-list .row-text',
    }),
  );
  expect(await screen.findByText('Suggested for a push day')).toBeTruthy();
  const suggestions = () =>
    screen
      .getAllByRole('button', { name: /^Add .*, for / })
      .map((b) => b.getAttribute('aria-label'));
  expect(suggestions()).toEqual([
    'Add Barbell Incline Bench Press - Medium Grip, for upper chest',
    'Add Dumbbell Shoulder Press, for shoulder press',
    'Add Triceps Pushdown, for triceps',
    'Add Side Lateral Raise, for side delts',
  ]);
  tap('Add Triceps Pushdown, for triceps');
  expect(row('Triceps Pushdown')).toBeTruthy();
  expect(suggestions()).not.toContain('Add Triceps Pushdown, for triceps');
  expect(suggestions()).toHaveLength(3);
});

test('without the library (no signal, nothing kept), the editor works with no suggestions', async () => {
  const { getExercises } = await import('./api');
  getExercises.mockRejectedValue(new Error('No signal'));
  getRoutines.mockResolvedValue([
    {
      id: 9,
      name: 'Push A',
      exercises: [{ exerciseId: 1, name: 'Barbell Bench Press - Medium Grip', sets: 3 }],
    },
  ]);
  render(<RoutineList token={token} plus onStart={vi.fn()} />);
  fireEvent.click(await screen.findByRole('button', { name: 'Edit Push A' }));
  await new Promise((r) => setTimeout(r, 20));
  expect(screen.queryByText(/^Suggested/)).toBeNull();
  expect(screen.queryByRole('alert')).toBeNull();
});

// The list left (a workout started, or a past one opened) while a start loads: it's dropped, or it
// would replace whatever was started since
test('Start hands over the laid-out workout, unless the list was left while it loaded', async () => {
  getRoutines.mockResolvedValue([
    { id: 9, name: 'Push A', exercises: [{ exerciseId: 1, name: 'Bench', sets: 3 }] },
  ]);
  const onStart = vi.fn();
  const start = async () => {
    let arrive;
    plannedDraft.mockReturnValueOnce(new Promise((r) => (arrive = r)));
    const view = render(<RoutineList token={token} plus onStart={onStart} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Start' }));
    return { view, arrive: (draft) => act(async () => arrive(draft)) };
  };

  const stayed = await start();
  await stayed.arrive({ name: 'stayed' });
  expect(onStart).toHaveBeenCalledWith({ name: 'stayed' });
  stayed.view.unmount();

  onStart.mockClear();
  const left = await start();
  left.view.unmount();
  await left.arrive({ name: 'left' });
  expect(onStart).not.toHaveBeenCalled();
});

const pushA = { id: 9, name: 'Push A', exercises: [] };
async function deletePushA() {
  getRoutines.mockResolvedValue([pushA]);
  render(<RoutineList token={token} plus onStart={vi.fn()} />);
  fireEvent.click(await screen.findByRole('button', { name: 'Edit Push A' }));
  tap('Delete routine');
  const dialog = within(screen.getByRole('dialog'));
  await act(async () => fireEvent.click(dialog.getByRole('button', { name: 'Delete' })));
}

test('deleting a routine goes back to the list, loaded again', async () => {
  deleteRoutine.mockResolvedValueOnce();
  getRoutines.mockResolvedValueOnce([pushA]).mockResolvedValueOnce([]); // before, then after
  await deletePushA();
  expect(deleteRoutine).toHaveBeenCalledWith(token, 9);
  expect(await screen.findByText(/^None yet\./)).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Edit Push A' })).toBeNull();
  expect(getRoutines).toHaveBeenCalledTimes(2);
});

test('a deleted routine goes at once, its editor with it, before the server answers', async () => {
  deleteRoutine.mockReturnValueOnce(new Promise(() => {}));
  await deletePushA();
  expect(screen.getByText(/^None yet\./)).toBeTruthy();
});

test('a delete that fails puts the routine back, and the list says why', async () => {
  deleteRoutine.mockRejectedValueOnce(new Error("Couldn't connect."));
  await deletePushA();
  expect(screen.getByRole('alert').textContent).toBe("Couldn't connect.");
  expect(screen.getByRole('button', { name: 'Edit Push A' })).toBeTruthy();
  expect(getRoutines).toHaveBeenCalledTimes(1);
});

test('a second delete waits for the first instead of being dropped', async () => {
  getRoutines.mockResolvedValueOnce([pushA, { id: 10, name: 'Pull B', exercises: [] }]);
  let finish;
  deleteRoutine.mockReturnValueOnce(new Promise((r) => (finish = r)));
  await deletePushA(); // its delete is still going
  fireEvent.click(screen.getByRole('button', { name: 'Edit Pull B' }));
  tap('Delete routine');
  const yes = within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete' });
  expect(yes.disabled).toBe(true);
  // The list loads again after Push A's delete, with Pull B still in it
  getRoutines.mockResolvedValueOnce([{ id: 10, name: 'Pull B', exercises: [] }]);
  await act(async () => finish());
  expect(yes.disabled, "Pull B's editor and its yes stay open").toBe(false);
  deleteRoutine.mockResolvedValueOnce();
  await act(async () => fireEvent.click(yes));
  expect(deleteRoutine.mock.calls).toEqual([
    [token, 9],
    [token, 10],
  ]);
});

test("a failed delete doesn't put the routine back twice when the list has loaded again since", async () => {
  const pullB = {
    id: 10,
    name: 'Pull B',
    exercises: [{ exerciseId: 4, name: 'Triceps Pushdown', sets: 3, supersetWithNext: false }],
  };
  getRoutines.mockResolvedValueOnce([pushA, pullB]);
  let fail;
  deleteRoutine.mockReturnValueOnce(new Promise((_, reject) => (fail = reject)));
  await deletePushA(); // its delete is still going
  // Pull B saved meanwhile: the list loads again, Push A still in it
  getRoutines.mockResolvedValueOnce([pushA, pullB]);
  fireEvent.click(screen.getByRole('button', { name: 'Edit Pull B' }));
  tap('Save changes');
  await screen.findByRole('button', { name: 'Edit Push A' });
  await act(async () => fail(new Error("Couldn't connect.")));
  expect(screen.getAllByRole('button', { name: 'Edit Push A' })).toHaveLength(1);
});

test('Back from the routine editor returns to the list, and the editor opens again on Forward', async () => {
  render(<RoutineList token={token} plus onStart={vi.fn()} />);
  fireEvent.click(await screen.findByRole('button', { name: 'New routine' }));
  expect(screen.getByLabelText('Name')).toBeTruthy();
  act(() => window.history.back());
  await screen.findByRole('button', { name: 'New routine' });
  expect(screen.queryByLabelText('Name')).toBeNull();
  act(() => window.history.forward());
  await screen.findByLabelText('Name');
});

test('a routine can be put in another order while editing', async () => {
  const item = (exerciseId, name) => ({
    exerciseId,
    name,
    sets: 3,
    reps: null,
    weightKg: null,
    rir: null,
    supersetWithNext: false,
  });
  getRoutines.mockResolvedValue([
    { id: 9, name: 'Push', exercises: [item(1, 'Bench'), item(3, 'Press'), item(4, 'Pushdown')] },
  ]);
  render(<RoutineList token={token} plus onStart={vi.fn()} />);
  fireEvent.click(await screen.findByRole('button', { name: /Edit/ }));
  tap('More for Pushdown');
  tap('Move up');
  tap('Save changes');
  await waitFor(() => expect(updateRoutine).toHaveBeenCalled());
  const [, , body] = updateRoutine.mock.calls.at(-1);
  expect(body.exercises.map((e) => e.exerciseId)).toEqual([1, 4, 3]);
});

test('a PT’s routines say so, and don’t use up a free member’s 3', async () => {
  const routine = (id, fromPt) => ({ id, name: `Routine ${id}`, fromPt, exercises: [] });
  // The 4th has no fromPt at all, as from an API not updated yet: the member's own
  const list = [routine(1, true), routine(2, false), routine(3, false), routine(4, undefined)];
  getRoutines.mockResolvedValue(list.slice(0, 3));
  const { unmount } = render(<RoutineList token={token} plus={false} onStart={vi.fn()} />);
  await waitFor(() => expect(screen.getAllByText('From your PT')).toHaveLength(1));
  expect(screen.getByRole('button', { name: 'New routine' })).toBeTruthy();
  unmount();

  getRoutines.mockResolvedValue([...list, routine(5, false)]);
  render(<RoutineList token={token} plus={false} onStart={vi.fn()} />);
  expect(await screen.findByText(/^Keeping more than 3 routines/)).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'New routine' })).toBeNull();
});
