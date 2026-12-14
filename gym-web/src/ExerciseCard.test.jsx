import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { expect, test, vi } from 'vitest';
import { ownRest } from './Draft';
import ExerciseCard from './ExerciseCard';

const set = (o = {}) => ({ weight: '', reps: '', rir: '', done: false, ...o });
const bench = (o = {}) => ({
  id: 1,
  name: 'Bench press',
  equipment: 'barbell',
  previous: [{ weightKg: 80, reps: 8 }],
  sets: [set(), set()],
  ...o,
});

// The card is controlled: onChange hands back change(exercise), which this applies, as WorkoutScreen does
function renderCard(props = {}) {
  let exercise = props.exercise ?? bench();
  const handlers = {
    onChange: vi.fn((change) => (exercise = change(exercise))),
    onTick: vi.fn(),
    onPlates: vi.fn(),
    onRemove: vi.fn(),
    onRemoveLastSet: vi.fn(),
  };
  render(
    <ExerciseCard
      unit="kg"
      showRir={false}
      past={false}
      suggestion={null}
      {...handlers}
      {...props}
      exercise={exercise}
    />,
  );
  return { ...handlers, exercise: () => exercise };
}

test("shows last time's numbers, and Plus's weight for today as advice and as the hint", () => {
  renderCard({ suggestion: { kg: 82.5, up: true } });
  expect(screen.getByText('Try 82.5 kg today: you hit every rep last time.')).toBeTruthy();
  // A no-break space in the page; Testing Library matches it as a plain one
  expect(screen.getByText('80 × 8')).toBeTruthy();
  expect(screen.getByLabelText('Set 1 weight in kg').placeholder).toBe('82.5');
});

test('the weight box takes a comma as a decimal point; reps take digits only', () => {
  const card = renderCard();
  fireEvent.change(screen.getByLabelText('Set 1 weight in kg'), { target: { value: '62,5' } });
  expect(card.exercise().sets[0].weight).toBe('62.5');
  fireEvent.change(screen.getByLabelText('Set 1 reps'), { target: { value: '8x' } });
  expect(card.exercise().sets[0].reps).toBe('', 'refused');
  fireEvent.change(screen.getByLabelText('Set 1 reps'), { target: { value: '12' } });
  expect(card.exercise().sets[0].reps).toBe('12');
});

test("a set can be ticked once there's something to log, and the tick goes to WorkoutScreen", () => {
  const card = renderCard();
  // Set 1 would log last time's 80 × 8; set 2 has nothing to log yet
  expect(screen.getByRole('button', { name: 'Set 2 done' }).disabled).toBe(true);
  fireEvent.click(screen.getByRole('button', { name: 'Set 1 done' }));
  expect(card.onTick).toHaveBeenCalledWith(0);
});

test("the only set's × goes to WorkoutScreen to ask; with more sets it just removes that one", () => {
  const card = renderCard();
  fireEvent.click(screen.getByRole('button', { name: 'Remove set 2' }));
  expect(card.exercise().sets).toHaveLength(1);
  expect(card.onRemoveLastSet).not.toHaveBeenCalled();
  cleanup();
  const one = renderCard({ exercise: bench({ sets: [set()] }) });
  const remove = screen.getByRole('button', { name: 'Remove set 1' });
  expect(remove.disabled).toBe(false);
  fireEvent.click(remove);
  expect(one.onRemoveLastSet).toHaveBeenCalled();
  expect(one.exercise().sets).toHaveLength(1);
});

test('Add set adds a left and a right row to a unilateral exercise', () => {
  const curl = {
    id: 2,
    name: 'Dumbbell Alternate Bicep Curl',
    equipment: 'dumbbell',
    previous: [],
    sets: [set()],
  };
  const card = renderCard({ exercise: curl });
  fireEvent.click(screen.getByRole('checkbox', { name: 'Unilateral' }));
  expect(card.exercise().sets.map((s) => s.side)).toEqual(['L', 'R']);
  fireEvent.click(screen.getByRole('button', { name: '+ Add set' }));
  expect(card.exercise().sets.map((s) => s.side)).toEqual(['L', 'R', 'L', 'R']);
});

test('only a one-sided exercise offers Unilateral, or one already laid out in left and right', () => {
  const box = () => screen.queryByRole('checkbox', { name: 'Unilateral' });
  renderCard({ exercise: bench({ name: 'Dumbbell Squat', equipment: 'dumbbell' }) });
  expect(box()).toBeNull();
  cleanup();
  renderCard({ exercise: bench({ name: 'Dumbbell Bicep Curl', equipment: 'dumbbell' }) });
  expect(box()).toBeTruthy();
  cleanup();
  renderCard({
    exercise: bench({ name: 'Dumbbell Squat', equipment: 'dumbbell', unilateral: true }),
  });
  expect(box().checked).toBe(true);
  cleanup();
  renderCard({ exercise: bench({ name: 'Barbell Walking Lunge' }) });
  expect(box()).toBeTruthy();
});

test('the rest picked is kept for that exercise and shown at once', () => {
  renderCard();
  const rest = screen.getByLabelText('Rest after Bench press');
  // Beside the name, the rest it will use: the default until one is picked
  expect(rest.closest('label').textContent).toMatch(/^Rest 1:30/);
  fireEvent.change(rest, { target: { value: '120' } });
  expect(ownRest(1)).toBe(120);
  expect(rest.value).toBe('120');
  expect(rest.closest('label').textContent).toMatch(/^Rest 2:00/);
});

test('the note box waits behind + Add a note, and opens ready to type', () => {
  const card = renderCard();
  expect(screen.queryByLabelText('Notes on Bench press')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Add a note on Bench press' }));
  const box = screen.getByLabelText('Notes on Bench press');
  expect(document.activeElement).toBe(box);
  fireEvent.change(box, { target: { value: 'Pause at the chest' } });
  expect(card.exercise().notes).toBe('Pause at the chest');
  // A note already there shows as it is
  cleanup();
  renderCard({ exercise: bench({ notes: 'Elbows in' }) });
  expect(screen.getByLabelText('Notes on Bench press').value).toBe('Elbows in');
  expect(screen.queryByRole('button', { name: 'Add a note on Bench press' })).toBeNull();
});

const more = (name) => fireEvent.click(screen.getByRole('button', { name: `More for ${name}` }));
const pick = (label) => fireEvent.click(screen.getByRole('button', { name: label }));

test("Plates, in the ⋯ menu, opens with the next set's weight and closes the menu", () => {
  const card = renderCard();
  more('Bench press');
  pick('Plates');
  expect(card.onPlates).toHaveBeenCalledWith('80');
  expect(screen.queryByRole('dialog')).toBeNull();
});

test('Remove exercise is in the ⋯ menu; Plates only for a barbell; Cancel does nothing', () => {
  let card = renderCard({ exercise: bench({ name: 'Dumbbell Fly', equipment: 'dumbbell' }) });
  more('Dumbbell Fly');
  expect(screen.queryByRole('button', { name: 'Plates' })).toBeNull();
  pick('Cancel');
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(card.onRemove).not.toHaveBeenCalled();
  cleanup();
  card = renderCard();
  more('Bench press');
  pick('Remove exercise');
  expect(card.onRemove).toHaveBeenCalledTimes(1);
});

test("Warm-up adds warm-up sets from the first working set's weight, before it", () => {
  const warmup = () => screen.getByRole('button', { name: 'Warm-up sets for Bench press' });
  renderCard({ exercise: bench({ previous: [] }) });
  expect(warmup().disabled, 'no weight yet').toBe(true);
  cleanup();
  const card = renderCard({
    exercise: bench({ previous: [], sets: [set({ weight: '100' }), set()] }),
  });
  fireEvent.click(warmup());
  expect(card.exercise().sets.map((s) => [s.type, s.weight, s.reps])).toEqual([
    ['warmup', '20', '10'],
    ['warmup', '40', '5'],
    ['warmup', '60', '3'],
    ['warmup', '80', '2'],
    [undefined, '100', ''],
    [undefined, '', ''],
  ]);
});

test("last time's weight is enough for Warm-up, but not once the first set is ticked", () => {
  renderCard();
  const warmup = () => screen.getByRole('button', { name: 'Warm-up sets for Bench press' });
  expect(warmup().disabled, '80 kg from last time').toBe(false);
  cleanup();
  renderCard({ exercise: bench({ sets: [set({ weight: '80', reps: '8', done: true }), set()] }) });
  expect(warmup().disabled).toBe(true);
});

test('a warm-up the button added shows no previous set', () => {
  renderCard({
    exercise: bench({
      sets: [set({ type: 'warmup', weight: '20', reps: '10' }), set()],
      previous: [{}, { weightKg: 80, reps: 8 }],
    }),
  });
  const cells = [...document.querySelectorAll('td.prev')].map((td) => td.textContent);
  expect(cells).toEqual(['–', '80\u00a0× 8']);
});

test("a set's weight over 1,000 says so at once, and reps of 0 once typing pauses", () => {
  vi.useFakeTimers();
  // Re-renders as the workout screen does, so the boxes hold what was typed
  function Live() {
    const [exercise, setExercise] = useState(bench());
    return (
      <ExerciseCard
        unit="kg"
        showRir={false}
        past={false}
        suggestion={null}
        exercise={exercise}
        onChange={setExercise}
        onTick={vi.fn()}
        onPlates={vi.fn()}
        onRemove={vi.fn()}
        onRemoveLastSet={vi.fn()}
      />
    );
  }
  render(<Live />);
  const weight = screen.getByLabelText('Set 1 weight in kg');
  const tooHeavy = () => screen.queryByText('Weight must be 0 to 1,000 kg.');
  fireEvent.change(weight, { target: { value: '1200' } });
  expect(tooHeavy()).toBeTruthy();
  expect(weight.getAttribute('aria-invalid')).toBe('true');
  expect(screen.getByRole('button', { name: 'Set 1 done' }).disabled).toBe(true);
  fireEvent.change(screen.getByLabelText('Set 1 reps'), { target: { value: '0' } });
  expect(screen.queryByText('Reps must be 1 to 1,000.')).toBeNull();
  act(() => vi.advanceTimersByTime(1000));
  expect(screen.getByText('Reps must be 1 to 1,000.')).toBeTruthy();
  fireEvent.change(weight, { target: { value: '120' } });
  expect(tooHeavy()).toBeNull();
  expect(weight.getAttribute('aria-invalid')).toBe('false');
  vi.useRealTimers();
});

const pullUp = (o = {}) =>
  bench({ name: 'Pullups', equipment: 'body only', previous: [], sets: [set()], ...o });

test('a bodyweight exercise shows the body weight, and its box is the added weight, 0 if blank', () => {
  renderCard({ exercise: pullUp(), bodyKg: 80 });
  expect(screen.getByText('80 kg').closest('.body-weight')).toBeTruthy();
  expect(screen.getByText('Any added weight goes in +kg')).toBeTruthy();
  expect(screen.getByRole('columnheader', { name: '+kg' })).toBeTruthy();
  expect(screen.getByLabelText('Set 1 added weight in kg').placeholder).toBe('0');
});

test('with no weigh-in it asks for the body weight and saves it in kg', async () => {
  const onBodyWeight = vi.fn(() => Promise.resolve());
  renderCard({ exercise: pullUp(), unit: 'lb', bodyKg: null, onBodyWeight });
  fireEvent.change(screen.getByLabelText('Your body weight (lb)'), { target: { value: '176' } });
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  });
  expect(onBodyWeight).toHaveBeenCalledWith(79.832);
});

test('a removed set can be put back from its own row for 5 seconds', () => {
  vi.useFakeTimers();
  const card = renderCard({ exercise: bench({ sets: [set({ reps: '5' }), set({ reps: '6' })] }) });
  fireEvent.click(screen.getByRole('button', { name: 'Remove set 1' }));
  expect(card.exercise().sets.map((s) => s.reps)).toEqual(['6']);
  const undo = screen.getByRole('button', { name: 'Undo removing set 1' });
  expect(document.activeElement, 'focus moves from the gone × to Undo').toBe(undo);
  fireEvent.click(undo);
  expect(card.exercise().sets.map((s) => s.reps)).toEqual(['5', '6']);
  expect(card.exercise().previous).toEqual(bench().previous);

  fireEvent.click(screen.getByRole('button', { name: 'Remove set 2' }));
  expect(screen.getByRole('button', { name: 'Undo removing set 2' })).toBeTruthy();
  act(() => vi.advanceTimersByTime(5000));
  expect(screen.queryByRole('button', { name: /^Undo/ })).toBeNull();
  vi.useRealTimers();
});

test("turning Unilateral on or adding warm-ups drops a pending Undo: its set's row and place are gone", () => {
  const lunge = bench({ name: 'Dumbbell Lunges', equipment: 'dumbbell' });
  renderCard({ exercise: lunge });
  fireEvent.click(screen.getByRole('button', { name: 'Remove set 1' }));
  expect(screen.getByRole('button', { name: 'Undo removing set 1' })).toBeTruthy();
  fireEvent.click(screen.getByRole('checkbox', { name: 'Unilateral' }));
  expect(screen.queryByRole('button', { name: /^Undo/ })).toBeNull();
  cleanup();

  renderCard();
  fireEvent.click(screen.getByRole('button', { name: 'Remove set 2' }));
  expect(screen.getByRole('button', { name: 'Undo removing set 2' })).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Warm-up sets for Bench press' }));
  expect(screen.queryByRole('button', { name: /^Undo/ })).toBeNull();
});

test("a barbell shows the plates for each side at the next set's weight, in their colours", () => {
  // 80 kg on a 20 kg bar: 30 a side
  renderCard({
    exercise: bench({ sets: [set({ weight: '60', done: true }), set({ weight: '80' })] }),
  });
  const row = document.querySelector('.plate-row');
  expect(row.textContent).toBe('Each side255kg');
  expect([...row.querySelectorAll('.plate-chip')].map((c) => c.className)).toEqual([
    'plate-chip red',
    'plate-chip ',
  ]);
  cleanup();
  renderCard({ exercise: bench({ equipment: 'dumbbell' }) });
  expect(document.querySelector('.plate-row'), 'not for dumbbells').toBeNull();
});

test('the hero card picks out the set to do now; a PR ticked shows as New best', () => {
  renderCard({
    current: true,
    exercise: bench({ sets: [set({ weight: '100', reps: '5', done: true, pr: true }), set()] }),
  });
  const rows = document.querySelectorAll('.set-table tbody tr');
  expect(rows[0].className).toBe('done pr');
  expect(rows[1].className).toBe('now');
  expect(screen.getByText('New best: 100 kg for 5')).toBeTruthy();
});
