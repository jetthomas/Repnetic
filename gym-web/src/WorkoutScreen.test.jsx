import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, onTestFinished, test, vi } from 'vitest';
import { createWorkout, getBest, getWeights, getWorkouts, logWeight, updateWorkout } from './api';
import { loadLibrary } from './exerciseCache';
import { forgetLoads } from './useLoad';
import WorkoutScreen from './WorkoutScreen';

vi.mock('./api', () => ({
  addFood: vi.fn(), // the outbox sends waiting foods with it
  createWorkout: vi.fn(() => Promise.resolve({})),
  getHowTo: vi.fn(() => Promise.resolve({ steps: ['Lie down.'] })),
  getPlusPrice: vi.fn(() => new Promise(() => {})),
  getBest: vi.fn(() => Promise.resolve({ e1rmKg: 120, previous: [] })),
  getWeights: vi.fn(() => Promise.resolve([{ date: '2026-11-29', kg: 80 }])),
  getWorkouts: vi.fn(),
  logWeight: vi.fn(),
  updateWorkout: vi.fn(() => Promise.resolve({})),
}));
vi.mock('./exerciseCache', () => ({
  loadLibrary: vi.fn(() => Promise.reject(new Error('offline'))),
}));
// Their own tests cover them; here the detail is just its Back and Do this again
vi.mock('./RoutineList', () => ({ default: () => null }));
vi.mock('./WorkoutDetail', () => ({
  default: ({ id, onBack, onRepeat }) => (
    <>
      <button type="button" onClick={onBack}>
        Back from {id}
      </button>
      <button type="button" onClick={() => onRepeat(draft([set()]))}>
        Do {id} again
      </button>
    </>
  ),
}));
// The picker's own tests cover it; here it just picks a squat
vi.mock('./ExercisePicker', () => ({
  default: ({ title, startMuscle, without, onPick }) => (
    <button
      type="button"
      title={`${title}, ${startMuscle}, not ${without}`}
      onClick={() => onPick({ id: 2, name: 'Squat', equipment: 'barbell' })}
    >
      Pick squat
    </button>
  ),
}));

const token = `x.${btoa(JSON.stringify({ sub: '7' }))}.y`;
const START = Date.UTC(2026, 10, 30, 9, 0);
const set = (o = {}) => ({ weight: '', reps: '', rir: '', done: false, ...o });
const draft = (sets) => ({
  clientId: 'c1',
  name: 'Push day',
  notes: '',
  startedAt: START,
  unit: 'kg',
  exercises: [
    {
      added: 'bench-1',
      id: 1,
      name: 'Bench press',
      equipment: 'barbell',
      previous: [{ weightKg: 80, reps: 8 }],
      best: 80,
      bestReps: 8,
      sets,
    },
  ],
});
const open = (sets = [set(), set()]) => {
  localStorage.setItem('workout-draft-7', JSON.stringify(draft(sets)));
  const onDone = vi.fn();
  render(<WorkoutScreen token={token} onDone={onDone} />);
  return onDone;
};
const tap = (name) => fireEvent.click(screen.getByRole('button', { name }));

const removeSet = (label) => tap(`Remove set ${label}`);

beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn();
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(START + 10 * 60_000);
});
afterEach(() => vi.useRealTimers());

test("a past workout's When stays between 1970 and now, however it's typed", () => {
  localStorage.setItem('workout-draft-7', JSON.stringify({ ...draft([set()]), past: true }));
  render(<WorkoutScreen token={token} onDone={vi.fn()} />);
  const when = screen.getByLabelText('When');
  const saved = () => JSON.parse(localStorage.getItem('workout-draft-7')).startedAt;
  // A typo'd year: the API refuses workouts before 1970 (workouts.rs)
  fireEvent.change(when, { target: { value: '0202-11-30T18:30' } });
  expect(saved()).toBe(Date.UTC(1970, 0, 1));
  fireEvent.change(when, { target: { value: '2099-01-01T00:00' } });
  expect(saved(), 'the future becomes now').toBe(START + 10 * 60_000);
});

test('ticking a set starts the rest; +15s moves it and Skip ends it', () => {
  open();
  tap('Set 1 done');
  const timer = () => screen.queryByRole('timer', { name: 'Rest time left' });
  expect(timer().textContent).toBe('1:30', 'the default rest');
  tap('15 seconds more');
  expect(timer().textContent).toBe('1:45');
  tap('Skip');
  expect(timer()).toBeNull();
});

test('a set beating the best before shows a PR', () => {
  open();
  fireEvent.change(screen.getByLabelText('Set 1 weight in kg'), { target: { value: '85' } });
  tap('Set 1 done');
  expect(document.querySelector('.pr-toast').textContent).toBe('New PR · Bench press 85 kg × 8');
});

test('Discard goes back to the dashboard, or on the Workout tab to its start page', () => {
  const onDone = open();
  const discard = () => {
    tap('Discard workout');
    tap('Discard');
  };
  discard();
  expect(onDone).toHaveBeenCalled();

  cleanup();
  localStorage.setItem('workout-draft-7', JSON.stringify(draft([set()])));
  const left = vi.fn();
  render(<WorkoutScreen token={token} stays onDone={left} />);
  discard();
  expect(left).not.toHaveBeenCalled();
  expect(localStorage.getItem('workout-draft-7')).toBeNull();
  expect(screen.getByRole('button', { name: 'Start workout' })).toBeTruthy();
});

test('Finish sends the ticked sets, timed to the last tick, and leaves the workout screen', async () => {
  const onDone = open();
  tap('Set 1 done');
  tap('Finish');
  expect(onDone).toHaveBeenCalled();
  expect(localStorage.getItem('workout-draft-7')).toBeNull();
  await waitFor(() => expect(createWorkout).toHaveBeenCalled());
  expect(createWorkout.mock.calls[0][1]).toMatchObject({
    clientId: 'c1',
    name: 'Push day',
    durationSec: 600,
    exercises: [
      {
        exerciseId: 1,
        supersetWithNext: false,
        sets: [{ weightKg: 80, reps: 8, rir: null }],
      },
    ],
  });
});

test('with the phone full the workout goes on, says so, and Finish waits for the server', async () => {
  const onDone = open();
  const full = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new DOMException('full', 'QuotaExceededError');
  });
  onTestFinished(() => full.mockRestore());
  const warning = () => screen.queryByText(/storage is full/);
  expect(warning()).toBeNull();
  tap('Set 1 done');
  expect(warning()).toBeTruthy();
  createWorkout.mockClear();
  createWorkout.mockRejectedValueOnce(new Error("Couldn't connect."));
  await act(async () => tap('Finish'));
  expect(screen.getByText("Couldn't connect.")).toBeTruthy();
  expect(onDone, 'not left while it is only here').not.toHaveBeenCalled();
  await act(async () => tap('Finish'));
  expect(onDone).toHaveBeenCalled();
  expect(createWorkout.mock.calls[1][1]).toMatchObject({
    clientId: 'c1',
    exercises: [{ exerciseId: 1, sets: [{ weightKg: 80, reps: 8 }] }],
  });
  expect(createWorkout.mock.calls[1][1].saveId).toHaveLength(36);
});

// 80 kg shows as 176.4 lb, which is 80.014 kg typed back in
test('editing a saved workout in lb changes that one, and leaves its weights exactly as they were', async () => {
  createWorkout.mockClear();
  localStorage.setItem('weight-unit', 'lb');
  onTestFinished(() => localStorage.removeItem('weight-unit'));
  const sets = [{ weightKg: 80, reps: 8, rir: null, side: null, type: null }];
  const saved = {
    id: 5,
    name: 'Push day',
    date: '2026-11-29T10:00:00Z',
    durationSec: 3600,
    exercises: [{ exerciseId: 1, name: 'Bench press', supersetWithNext: false, sets }],
  };
  const onDone = vi.fn();
  render(<WorkoutScreen token={token} saved={saved} onDone={onDone} />);
  expect(screen.getByLabelText('Set 1 weight in lb').value).toBe('176.4');
  fireEvent.change(screen.getByLabelText('Set 1 reps'), { target: { value: '9' } });
  tap('Save changes');
  await waitFor(() => expect(onDone).toHaveBeenCalled());
  expect(updateWorkout).toHaveBeenCalledWith(token, 5, expect.anything());
  expect(updateWorkout.mock.calls[0][2].exercises[0].sets[0]).toMatchObject({
    weightKg: 80,
    reps: 9,
  });
  expect(createWorkout, 'not saved a second time').not.toHaveBeenCalled();
  expect(JSON.parse(localStorage.getItem('outbox') ?? '[]')).toEqual([]);
});

test('Finish asks first when sets have numbers but no tick, and says so when nothing is ticked', () => {
  const onDone = open();
  tap('Finish');
  expect(screen.getByText('Tick at least one set before finishing.')).toBeTruthy();
  fireEvent.change(screen.getByLabelText('Set 2 reps'), { target: { value: '6' } });
  tap('Finish');
  expect(screen.getByText('Finish with unticked sets?')).toBeTruthy();
  expect(onDone).not.toHaveBeenCalled();
});

test("removing an exercise's only set warns that it removes the exercise, then does on a yes", () => {
  open([set({ weight: '80', reps: '8' })]);
  removeSet('1');
  expect(screen.getByText('Remove Bench press?')).toBeTruthy();
  expect(
    screen.getByText(
      'This is its only set, so removing it removes the whole exercise from this workout.',
    ),
  ).toBeTruthy();
  tap('Cancel');
  expect(screen.getByRole('region', { name: 'Bench press' })).toBeTruthy();
  removeSet('1');
  tap('Remove exercise');
  expect(screen.queryByRole('region', { name: 'Bench press' })).toBeNull();
});

// Last time's squat sets, sent when the test says: weak signal holds them up
function squatHistoryOnItsWay() {
  let arrive;
  getBest.mockReturnValue(new Promise((resolve) => (arrive = resolve)));
  return (previous) => act(async () => arrive({ e1rmKg: 120, previous }));
}
const squat = () => within(screen.getByRole('region', { name: 'Squat' }));
const lastTime = [
  { weightKg: 100, reps: 5, type: 'warmup' },
  { weightKg: 140, reps: 5 },
];

test('a picked exercise shows at once, then is laid out like last time when that arrives', async () => {
  const arrive = squatHistoryOnItsWay();
  open();
  tap('Add exercise');
  tap('Pick squat');
  // Before the server answers: there already, so nobody adds it a second time
  expect(squat().getAllByRole('textbox', { name: /weight/ })).toHaveLength(1);
  await arrive(lastTime);
  expect(squat().getAllByRole('textbox', { name: /weight/ })).toHaveLength(2);
  expect(squat().getByRole('button', { name: /^Set W: Warm-up/ })).toBeTruthy();
});

test('a row already typed into before last time arrives is kept as it is', async () => {
  const arrive = squatHistoryOnItsWay();
  open();
  tap('Add exercise');
  tap('Pick squat');
  fireEvent.change(squat().getByLabelText('Set 1 weight in kg'), { target: { value: '60' } });
  await arrive(lastTime);
  expect(squat().getAllByRole('textbox', { name: /weight/ })).toHaveLength(1);
  expect(squat().getByLabelText('Set 1 weight in kg').value).toBe('60');
});

// A pull-up as the only exercise; its best so far is a 100 kg one-rep max, or 20 reps with no load
const openPullUp = (o = {}) => {
  const pullUp = {
    id: 3,
    name: 'Pullups',
    equipment: 'body only',
    previous: [],
    best: 100,
    bestReps: 20,
    sets: [set({ weight: '0', reps: '8' })],
  };
  localStorage.setItem(
    'workout-draft-7',
    JSON.stringify({ ...draft([]), exercises: [pullUp], ...o }),
  );
  render(<WorkoutScreen token={token} onDone={vi.fn()} />);
};

test('a bodyweight exercise picks up the latest weigh-in', async () => {
  openPullUp();
  expect((await screen.findByText('80 kg')).closest('.body-weight')).toBeTruthy();
});

test('a past workout takes the weigh-in from around its own day, not the latest', async () => {
  getWeights.mockResolvedValue([
    { date: '2026-06-01', kg: 90 },
    { date: '2026-11-29', kg: 80 },
  ]);
  onTestFinished(() => getWeights.mockResolvedValue([{ date: '2026-11-29', kg: 80 }]));
  openPullUp({ past: true, minutes: '60' });
  expect(await screen.findByText('80 kg')).toBeTruthy();
  const when = (value) => fireEvent.change(screen.getByLabelText('When'), { target: { value } });
  when('2026-07-15T18:00');
  expect(await screen.findByText('90 kg')).toBeTruthy();
  // Before any weigh-in it asks, and the answer is this workout's alone: no weigh-in for today
  when('2026-05-01T18:00');
  const box = await screen.findByLabelText('Your body weight (kg)');
  fireEvent.change(box, { target: { value: '95' } });
  fireEvent.click(within(box.closest('form')).getByRole('button', { name: 'Save' }));
  expect(await screen.findByText('95 kg')).toBeTruthy();
  expect(logWeight).not.toHaveBeenCalled();
});

test("a bodyweight set's PR counts the body weight", () => {
  // 80 kg × 8 is a one-rep max of 101.3 kg: over 100, though 8 reps aren't over 20
  openPullUp({ bodyKg: 80 });
  tap('Set 1 done');
  expect(screen.getByText('New PR · Pullups 8 reps')).toBeTruthy();
});

test('with no workout, Recent workouts lists the last five; one opens, Back returns, Do this again starts it', async () => {
  getWorkouts.mockResolvedValue(
    [1, 2, 3, 4, 5, 6].map((id) => ({
      id,
      name: `Workout ${id}`,
      date: '2026-11-29',
      sets: 3,
      durationSec: id === 1 ? 600 : null,
    })),
  );
  render(<WorkoutScreen token={token} onDone={vi.fn()} />);
  const recent = await screen.findByRole('region', { name: 'Recent workouts' });
  expect(within(recent).getAllByRole('button')).toHaveLength(5);
  expect(within(recent).getByText('3 sets in 10 min')).toBeTruthy();
  expect(within(recent).getAllByText('3 sets')).toHaveLength(4);

  fireEvent.click(within(recent).getByRole('button', { name: /Workout 2/ }));
  tap('Back from 2');
  fireEvent.click(await screen.findByRole('button', { name: /Workout 2/ }));
  tap('Do 2 again');
  expect(screen.getByText('Bench press')).toBeTruthy();
});

test('Recent workouts is left out, not shown stale, when loading it again fails', async () => {
  getWorkouts.mockResolvedValueOnce([{ id: 1, name: 'Workout 1', date: '2026-11-29', sets: 3 }]);
  render(<WorkoutScreen token={token} onDone={vi.fn()} />);
  fireEvent.click(await screen.findByRole('button', { name: /Workout 1/ }));
  getWorkouts.mockRejectedValueOnce(new Error('offline'));
  tap('Back from 1');
  await waitFor(() => expect(screen.queryByRole('region', { name: 'Recent workouts' })).toBeNull());
});

test('with no workout the tab is headed Workout, with Start workout and Log a past workout beside it', () => {
  getWorkouts.mockResolvedValue([]);
  render(<WorkoutScreen token={token} onDone={vi.fn()} />);
  const head = () => screen.queryByRole('heading', { level: 1, name: 'Workout' });
  expect(head()).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Log a past workout' })).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Start workout' }));
  expect(head(), 'a workout has started').toBeNull();
  expect(localStorage.getItem('workout-draft-7')).not.toBeNull();
});

test("removing an exercise doesn't hand a set's pending Undo to the one after it", () => {
  const two = draft([set({ reps: '5' }), set({ reps: '6' })]);
  two.exercises.push({ ...two.exercises[0], added: 'bench-2', sets: [set({ reps: '9' })] });
  localStorage.setItem('workout-draft-7', JSON.stringify(two));
  render(<WorkoutScreen token={token} onDone={vi.fn()} />);
  removeSet('2');
  expect(screen.getByRole('button', { name: 'Undo removing set 2' })).toBeTruthy();
  // The same exercise twice: the first one goes, nothing ticked, so it goes at once
  tap('More for Bench press');
  tap('Remove exercise');
  expect(
    screen.queryByRole('button', { name: /^Undo/ }),
    "the second one's card has no Undo",
  ).toBeNull();
  const left = JSON.parse(localStorage.getItem('workout-draft-7')).exercises;
  expect(left.map((e) => e.sets.map((s) => s.reps))).toEqual([['9']]);
});

test('a draft saved before each exercise had its own id gets one, so its cards keep their keys', () => {
  const old = draft([set()]);
  delete old.exercises[0].added;
  localStorage.setItem('workout-draft-7', JSON.stringify(old));
  render(<WorkoutScreen token={token} onDone={vi.fn()} />);
  const [bench] = JSON.parse(localStorage.getItem('workout-draft-7')).exercises;
  expect(bench.added).toEqual(expect.any(String));
});

// Bench press with one set ticked, then a squat and a row, one set each
const three = (o = {}) => {
  const d = draft([set({ done: true }), set({ weight: '80', reps: '8' })]);
  const other = (name) => ({
    ...d.exercises[0],
    added: name,
    name,
    sets: [set({ weight: '50', reps: '5' })],
  });
  return { ...d, exercises: [d.exercises[0], other('Squat'), other('Row')], ...o };
};
const show = (d) => {
  localStorage.setItem('workout-draft-7', JSON.stringify(d));
  render(<WorkoutScreen token={token} onDone={vi.fn()} />);
};
// The open exercise is the only region; the others are a row each
const openOne = () => screen.getAllByRole('region').map((r) => r.getAttribute('aria-label'));

test('one exercise is open: a tap opens another, and it stays open with every set ticked', () => {
  show(three());
  expect(openOne()).toEqual(['Bench press']);
  expect(screen.getByText('1 of 4 sets done')).toBeTruthy();
  tap(/^Row/);
  expect(openOne()).toEqual(['Row']);
  expect(document.activeElement.getAttribute('aria-label')).toBe('Row');
  tap('Set 1 done');
  expect(openOne(), 'its last set').toEqual(['Row']);
  tap('+ Add set');
  expect(openOne()).toEqual(['Row']);
  expect(screen.getByText('2 of 5 sets done'), 'added to the one just done').toBeTruthy();
  expect(screen.getByRole('button', { name: 'Set 2 done' })).toBeTruthy();
});

test('ticking or removing the last unticked set leaves the exercise open, though never picked', () => {
  show(three());
  tap('Remove set 2');
  expect(openOne()).toEqual(['Bench press']);
  tap('Undo removing set 2');
  tap('Set 2 done');
  expect(openOne()).toEqual(['Bench press']);
  tap('+ Add set');
  expect(screen.getByRole('button', { name: 'Remove set 3' })).toBeTruthy();
});

test('Superset with next in the menu links two, and ticking a set then opens the other', () => {
  const d = three();
  d.exercises[1].sets.push(set({ weight: '50', reps: '5' }));
  d.exercises[0].sets.push(set({ weight: '80', reps: '8' }));
  show(d);
  tap('More for Bench press');
  tap('Superset with next');
  expect(screen.getByText('Superset with the one below')).toBeTruthy();
  tap('Set 2 done');
  expect(openOne()).toEqual(['Squat']);
  expect(screen.queryByRole('timer', { name: 'Rest time left' }), 'no rest yet').toBeNull();
  tap('Set 1 done');
  expect(openOne()).toEqual(['Bench press']);
  expect(screen.getByRole('timer', { name: 'Rest time left' })).toBeTruthy();
  tap('More for Bench press');
  tap('Split superset');
  expect(screen.queryByText('Superset with the one below')).toBeNull();
});

test('a workout in progress is headed with its name, for screen readers', () => {
  open();
  expect(screen.getByRole('heading', { level: 1, name: 'Push day' })).toBeTruthy();
});

test("a past workout opened from Recent workouts: the browser's Back returns to the list", async () => {
  getWorkouts.mockResolvedValue([{ id: 2, name: 'Workout 2', date: '2026-11-29', sets: 3 }]);
  render(<WorkoutScreen token={token} onDone={vi.fn()} />);
  const recent = await screen.findByRole('region', { name: 'Recent workouts' });
  fireEvent.click(within(recent).getByRole('button', { name: /Workout 2/ }));
  await screen.findByRole('button', { name: 'Back from 2' });
  act(() => window.history.back());
  await screen.findByRole('region', { name: 'Recent workouts' });
});

test('a rest goes on counting after a look at another tab, and says when it is over', () => {
  open();
  tap('Set 1 done');
  cleanup();
  vi.setSystemTime(START + 10 * 60_000 + 30_000);
  render(<WorkoutScreen token={token} onDone={vi.fn()} />);
  expect(screen.getByRole('timer', { name: 'Rest time left' }).textContent).toBe('1:00');
  cleanup();
  vi.setSystemTime(START + 10 * 60_000 + 91_000);
  render(<WorkoutScreen token={token} onDone={vi.fn()} />);
  expect(screen.queryByRole('timer', { name: 'Rest time left' })).toBeNull();
  expect(document.querySelector('.pr-toast').textContent).toMatch(/^Rest over/);
});

test('the screen stays on while a rest runs, and only then', async () => {
  const release = vi.fn();
  const request = vi.fn(() => Promise.resolve({ release }));
  Object.defineProperty(navigator, 'wakeLock', { configurable: true, value: { request } });
  try {
    open();
    expect(request).not.toHaveBeenCalled();
    tap('Set 1 done');
    expect(request).toHaveBeenCalledWith('screen');
    await act(async () => {});
    tap('Skip');
    expect(release).toHaveBeenCalled();
  } finally {
    delete navigator.wakeLock;
  }
});

test('Move down in the ⋯ swaps two exercises, ticked sets and all', () => {
  const two = draft([set({ weight: '80', reps: '8', done: true }), set()]);
  two.exercises.push({
    ...two.exercises[0],
    added: 'press-1',
    id: 3,
    name: 'Press',
    sets: [set()],
  });
  localStorage.setItem('workout-draft-7', JSON.stringify(two));
  render(<WorkoutScreen token={token} onDone={vi.fn()} />);
  const names = () => screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent);
  tap('More for Bench press');
  expect(screen.queryByRole('button', { name: 'Move up' }), 'already first').toBeNull();
  tap('Move down');
  expect(names()[0]).toMatch(/^Press/);
  expect(names()[1], 'still the open one').toBe('Bench press');
  const saved = JSON.parse(localStorage.getItem('workout-draft-7'));
  expect(saved.exercises[1].sets[0].done).toBe(true);
  expect(document.activeElement.getAttribute('aria-label')).toBe('More for Bench press');
});

// draftSync.js saves what another device did, then says so with this event
const fromElsewhere = (next) => {
  if (next) localStorage.setItem('workout-draft-7', JSON.stringify(next));
  else localStorage.removeItem('workout-draft-7');
  act(() => window.dispatchEvent(new Event('draft-replaced')));
};

// Dragging one by its handle (useReorder.js). The fake browser lays nothing out: every row measures 0,
// and the 48px a closed-up row takes does the rest
const saved = () => JSON.parse(localStorage.getItem('workout-draft-7')).exercises;
const order = () => saved().map((e) => e.name);
const handle = (name) => screen.getByRole('button', { name: `Move ${name}` });
const pickUp = (name) => {
  vi.stubGlobal('scrollBy', vi.fn());
  fireEvent.pointerDown(handle(name), { clientY: 300, pointerId: 1, button: 0 });
};
const dragBy = (y) => fireEvent.pointerMove(document, { clientY: 300 + y, pointerId: 1 });
const letGo = () => fireEvent.pointerUp(document, { pointerId: 1 });

test('an exercise dragged to another place lands there, and the open one and ticked sets stay as they were', () => {
  show(three());
  pickUp('Squat');
  expect(document.querySelector('.workout-list.lifted .held').textContent).toMatch(/^Squat/);
  dragBy(-48);
  expect(order(), 'only made room so far').toEqual(['Bench press', 'Squat', 'Row']);
  letGo();
  expect(document.querySelector('.lifted')).toBeNull();
  expect(order()).toEqual(['Squat', 'Bench press', 'Row']);
  expect(openOne(), 'though Squat is now the first with a set left').toEqual(['Bench press']);
  expect(saved()[1].sets.map((s) => s.done)).toEqual([true, false]);
  expect(screen.getByText('Squat is now 1 of 3').getAttribute('role')).toBe('status');
});

test('the open exercise is dragged by its own handle, and what was half done in it is kept', () => {
  show(three());
  tap('Remove set 2');
  pickUp('Bench press');
  dragBy(2 * 48);
  letGo();
  expect(order()).toEqual(['Squat', 'Row', 'Bench press']);
  tap('Undo removing set 2');
  expect(saved()[2].sets).toHaveLength(2);
});

test('the arrow keys on a handle move an exercise without opening it, and the handle keeps the focus', () => {
  show(three());
  fireEvent.keyDown(handle('Row'), { key: 'ArrowUp' });
  expect(order()).toEqual(['Bench press', 'Row', 'Squat']);
  expect(openOne()).toEqual(['Bench press']);
  expect(document.activeElement).toBe(handle('Row'));
});

test('an exercise on its own has no handle', () => {
  open();
  expect(screen.queryByRole('button', { name: 'Move Bench press' })).toBeNull();
});

test('a set ticked on another device during a drag is kept when it is let go', () => {
  show(three());
  pickUp('Squat');
  dragBy(-48);
  const d = three();
  d.exercises[2].sets[0].done = true;
  fromElsewhere(d);
  letGo();
  expect(order()).toEqual(['Squat', 'Bench press', 'Row']);
  expect(saved()[2].sets[0].done).toBe(true);
});

test('an exercise removed on another device during a drag ends it, with nothing moved', () => {
  show(three());
  pickUp('Row');
  dragBy(-2 * 48);
  const d = three();
  d.exercises.splice(1, 1);
  fromElsewhere(d);
  expect(document.querySelector('.lifted')).toBeNull();
  dragBy(-48);
  letGo();
  expect(order()).toEqual(['Bench press', 'Row']);
  expect([...document.querySelectorAll('.workout-item')].map((e) => e.style.translate)).toEqual([
    '',
    '',
  ]);
  // Every one of them, and the list with it
  pickUp('Row');
  fromElsewhere({ ...three(), exercises: [] });
  dragBy(-48);
  expect(screen.queryByText('Row')).toBeNull();
});

test('a set ticked on another device shows here at once', () => {
  open();
  const bench = set({ weight: '80', reps: '8', done: true, doneAt: START });
  fromElsewhere(draft([bench, set()]));
  expect(screen.getByRole('button', { name: 'Set 1 done' }).getAttribute('aria-pressed')).toBe(
    'true',
  );
});

test('a Remove question open when another device changes the workout closes', () => {
  open([set()]);
  removeSet('1');
  expect(screen.getByText('Remove Bench press?')).toBeTruthy();
  fromElsewhere({ ...draft([]), exercises: [] });
  expect(screen.queryByText(/^Remove .*\?$/)).toBeNull();
});

test('a workout ended on another device leaves the screen, and is not saved again', () => {
  const onDone = open();
  fromElsewhere(null);
  expect(onDone).toHaveBeenCalled();
  expect(localStorage.getItem('workout-draft-7')).toBeNull();
});

test('Start opens the workout another device began meanwhile, not a new one over it', async () => {
  getWorkouts.mockResolvedValue([]);
  render(<WorkoutScreen token={token} onDone={vi.fn()} />);
  localStorage.setItem('workout-draft-7', JSON.stringify(draft([set()])));
  tap('Start workout');
  expect(screen.getByText('Bench press')).toBeTruthy();
  expect(JSON.parse(localStorage.getItem('workout-draft-7')).clientId).toBe('c1');
});

// The draft's exercise is id 1
const inLibrary = (howTo) => ({ id: 1, howTo, primaryMuscles: ['chest'], secondaryMuscles: [] });
const openMenu = async (props, howTo = true) => {
  onTestFinished(forgetLoads);
  loadLibrary.mockResolvedValueOnce([{ ...inLibrary(howTo), name: 'Bench press' }]);
  localStorage.setItem('workout-draft-7', JSON.stringify(draft([set()])));
  render(<WorkoutScreen token={token} onDone={vi.fn()} {...props} />);
  await act(async () => {}); // the library arrives
  tap('More for Bench press');
};

test("How to in an exercise's menu shows a Plus member its steps", async () => {
  await openMenu({ plus: true });
  tap('How to');
  expect(await screen.findByText('Lie down.')).toBeTruthy();
});

test('How to says Plus to a free member, and opens what Plus has', async () => {
  await openMenu({ plus: false });
  fireEvent.click(screen.getByRole('button', { name: /^How to\s*Plus$/ }));
  expect(screen.getByRole('heading', { name: 'Upgrade to Repnetic Plus' })).toBeTruthy();
});

test.each([
  ['an exercise with no steps', { plus: true }, false],
  ['offline mode, which has no signal for them', { token: null, plus: undefined }, true],
])('there is no How to for %s', async (_, props, howTo) => {
  if (props.token === null) localStorage.setItem('user-id', '7');
  await openMenu(props, howTo);
  expect(screen.queryByRole('button', { name: /How to/ })).toBeNull();
});

const BENCH = 'Barbell Bench Press - Medium Grip';
const benchLibrary = [
  { id: 1, name: BENCH, equipment: 'barbell', primaryMuscles: ['chest'], secondaryMuscles: [] },
  {
    id: 4,
    name: 'Dumbbell Bench Press',
    equipment: 'dumbbell',
    primaryMuscles: ['chest'],
    secondaryMuscles: [],
  },
];
// Bench press in a superset with a row under it, and its ⋯ menu open
const openSwap = async (name, sets) => {
  onTestFinished(forgetLoads);
  loadLibrary.mockResolvedValueOnce(benchLibrary);
  const d = draft(sets);
  const [bench] = d.exercises;
  d.exercises = [
    { ...bench, name, withNext: true, notes: 'seat on 4' },
    { ...bench, added: 'row-1', id: 3, name: 'Row' },
  ];
  localStorage.setItem('workout-draft-7', JSON.stringify(d));
  render(<WorkoutScreen token={token} onDone={vi.fn()} />);
  await act(async () => {}); // the library arrives
  tap(`More for ${name}`);
};
const kept = () => JSON.parse(localStorage.getItem('workout-draft-7')).exercises;

test('Swap exercise puts a close match in the same place, with as many sets and its own last time', async () => {
  // 3 working sets, one of them typed in, after a warm-up
  await openSwap(BENCH, [set({ type: 'warmup' }), set({ weight: '80' }), set(), set()]);
  tap('Swap exercise');
  getBest.mockResolvedValueOnce({
    e1rmKg: 40,
    previous: [
      { weightKg: 15, reps: 10, type: 'warmup' },
      { weightKg: 30, reps: 10 },
    ],
  });
  tap('Dumbbell Bench Press');
  await waitFor(() => expect(kept()[0].best).toBe(40));
  const [first, second] = kept();
  expect(first).toMatchObject({ id: 4, name: 'Dumbbell Bench Press', withNext: true, from: 1 });
  expect(first.sets).toEqual([set(), set(), set()]);
  expect(first.previous, 'no warm-up beside a working set').toEqual([{ weightKg: 30, reps: 10 }]);
  expect(first.notes, "the old machine's note").toBeUndefined();
  expect(first.added, 'a new one: another phone may tick the old').not.toBe('bench-1');
  expect(second.name).toBe('Row');
  expect(document.activeElement.id).toBe(first.added);
  // And back again
  tap('More for Dumbbell Bench Press');
  tap('Swap exercise');
  expect(screen.getByRole('button', { name: BENCH })).toBeTruthy();
});

test('swapping to a one-sided exercise lays each set out as left and right, like last time', async () => {
  await openSwap(BENCH, [set(), set()]);
  tap('Swap exercise');
  getBest.mockResolvedValueOnce({
    e1rmKg: 40,
    previous: ['L', 'R'].map((side) => ({ weightKg: 30, reps: 10, side })),
  });
  tap('Dumbbell Bench Press');
  await waitFor(() => expect(kept()[0].unilateral).toBe(true));
  expect(kept()[0].sets.map((s) => s.side)).toEqual(['L', 'R', 'L', 'R']);
});

test('with no close match, or after Pick another, the whole library opens on the same muscle', async () => {
  await openSwap(BENCH, [set()]);
  tap('Swap exercise');
  tap('Pick another');
  expect(screen.getByTitle(`Swap ${BENCH}, chest, not 1`)).toBeTruthy();
  tap('Pick squat');
  expect(kept().map((e) => e.name)).toEqual(['Squat', 'Row']);
  cleanup();
  await openSwap('My press', [set()]);
  tap('Swap exercise');
  expect(screen.getByTitle(/^Swap My press/)).toBeTruthy();
});

test('a set ticked is work done, so there is no Swap exercise', async () => {
  await openSwap(BENCH, [set({ weight: '80', reps: '8', done: true }), set()]);
  expect(screen.queryByRole('button', { name: 'Swap exercise' })).toBeNull();
  expect(screen.getByRole('button', { name: 'Remove exercise' })).toBeTruthy();
});
