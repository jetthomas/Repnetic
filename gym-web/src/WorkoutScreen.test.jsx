import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { createWorkout, getLastSets } from './api';
import WorkoutScreen from './WorkoutScreen';

vi.mock('./api', () => ({
  createWorkout: vi.fn(() => Promise.resolve({})),
  getLastSets: vi.fn(),
  getBest: vi.fn(() => Promise.resolve({ e1rmKg: 120 })),
  getWeights: vi.fn(() => Promise.resolve([{ date: '2026-11-29', kg: 80 }])),
  logWeight: vi.fn(),
}));
// The picker's own tests cover it; here it just picks a squat
vi.mock('./ExercisePicker', () => ({
  default: ({ onPick }) => (
    <button type="button" onClick={() => onPick({ id: 2, name: 'Squat', equipment: 'barbell' })}>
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

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(START + 10 * 60_000);
});
afterEach(() => vi.useRealTimers());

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
  expect(screen.getByRole('status', { name: '' }).textContent).toBe(
    'New PR · Bench press 85 kg × 8',
  );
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

test('Finish asks first when sets have numbers but no tick, and says so when nothing is ticked', () => {
  const onDone = open();
  tap('Finish');
  expect(screen.getByText('Tick at least one set before finishing.')).toBeTruthy();
  fireEvent.change(screen.getByLabelText('Set 2 reps'), { target: { value: '6' } });
  tap('Finish');
  expect(screen.getByText('Finish with unticked sets?')).toBeTruthy();
  expect(onDone).not.toHaveBeenCalled();
});

test("the × on an exercise's only set warns that it removes the exercise, then does on a yes", () => {
  open([set({ weight: '80', reps: '8' })]);
  tap('Remove set 1');
  expect(screen.getByText('Remove Bench press?')).toBeTruthy();
  expect(
    screen.getByText(
      'This is its only set, so removing it removes the whole exercise from this workout.',
    ),
  ).toBeTruthy();
  tap('Cancel');
  expect(screen.getByRole('region', { name: 'Bench press' })).toBeTruthy();
  tap('Remove set 1');
  tap('Remove exercise');
  expect(screen.queryByRole('region', { name: 'Bench press' })).toBeNull();
});

// Last time's squat sets, sent when the test says: weak signal holds them up
function squatHistoryOnItsWay() {
  let arrive;
  getLastSets.mockReturnValue(new Promise((resolve) => (arrive = resolve)));
  return (sets) => act(async () => arrive(sets));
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

test("a bodyweight set's PR counts the body weight", () => {
  // 80 kg × 8 is a one-rep max of 101.3 kg: over 100, though 8 reps aren't over 20
  openPullUp({ bodyKg: 80 });
  tap('Set 1 done');
  expect(screen.getByText('New PR · Pullups 8 reps')).toBeTruthy();
});
