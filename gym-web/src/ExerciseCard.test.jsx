import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { expect, test, vi } from 'vitest';
import { ownRest } from './Draft';
import ExerciseCard, { ExerciseRow } from './ExerciseCard';

Element.prototype.scrollIntoView = vi.fn(); // jsdom has none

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

const more = (name = 'Bench press') =>
  fireEvent.click(screen.getByRole('button', { name: `More for ${name}` }));
const pick = (label) => fireEvent.click(screen.getByRole('button', { name: label }));
// A set's own menu, from its number
const openSet = (label) => pick(new RegExp(`^Set ${label}: `));
const removeSet = (label) => pick(`Remove set ${label}`);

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

test('removing the only set goes to WorkoutScreen to ask; with more sets it just goes', () => {
  const card = renderCard();
  removeSet('2');
  expect(card.exercise().sets).toHaveLength(1);
  expect(card.onRemoveLastSet).not.toHaveBeenCalled();
  cleanup();
  const one = renderCard({ exercise: bench({ sets: [set()] }) });
  removeSet('1');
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
  more();
  const rest = screen.getByLabelText('Rest after Bench press');
  // The rest it will use: the default until one is picked
  expect(rest.closest('label').textContent).toMatch(/^Rest between sets1:30/);
  fireEvent.change(rest, { target: { value: '120' } });
  expect(ownRest(1)).toBe(120);
  expect(rest.value).toBe('120');
  expect(rest.closest('label').textContent).toMatch(/^Rest between sets2:00/);
  cleanup();
  renderCard({ past: true });
  more();
  expect(screen.queryByLabelText('Rest after Bench press'), 'none typed in afterwards').toBeNull();
});

test('the note box waits behind Add a note in the menu, and opens ready to type', () => {
  const card = renderCard();
  expect(screen.queryByLabelText('Notes on Bench press')).toBeNull();
  more();
  pick('Add a note');
  const box = screen.getByLabelText('Notes on Bench press');
  expect(document.activeElement).toBe(box);
  fireEvent.change(box, { target: { value: 'Pause at the chest' } });
  expect(card.exercise().notes).toBe('Pause at the chest');
  // A note already there shows as it is
  cleanup();
  const noted = renderCard({ exercise: bench({ notes: 'Elbows in' }) });
  expect(screen.getByLabelText('Notes on Bench press').value).toBe('Elbows in');
  more();
  expect(screen.queryByRole('button', { name: 'Add a note' })).toBeNull();
  pick('Remove note');
  expect(noted.exercise().notes).toBe('');
});

test("Plates, in the ⋯ menu, opens with the next set's weight and closes the menu", () => {
  renderCard();
  more('Bench press');
  pick('Plates');
  expect(screen.getAllByRole('dialog')).toHaveLength(1);
  expect(screen.getByLabelText('Weight (kg)').value).toBe('80');
});

test('plates tapped off and on the bar set the weight, and the card keeps the ones chosen', () => {
  const card = renderCard();
  const says = () => screen.getByRole('status').textContent;
  pick('Change plates');
  expect(says()).toBe('Each side: 25, 5');
  pick('Take off 25 kg');
  expect(screen.getByLabelText('Weight (kg)').value).toBe('30');
  // 10 and 10, not the 20 the app would pick
  pick('10');
  pick('10');
  expect(says()).toBe('Each side: 10, 10, 5');
  pick('Use 70 kg');
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(card.exercise().sets.map((s) => s.weight)).toEqual(['70', '']);
  const after = card.exercise();
  cleanup();
  renderCard({ exercise: after });
  expect(document.querySelector('.barbell-text').textContent).toBe('Each side 10 + 10 + 5');
  cleanup();

  // A weight typed since then is loaded the usual way again
  renderCard({ exercise: { ...after, sets: [set({ weight: '60' })] } });
  expect(document.querySelector('.barbell-text').textContent).toBe('Each side 20');
  cleanup();

  // Every set ticked: nothing to give it to
  renderCard({ exercise: bench({ sets: [set({ weight: '80', done: true })] }) });
  pick('Change plates');
  expect(screen.queryByRole('button', { name: /^Use / })).toBeNull();
});

test('a lighter bar keeps the plates on it, and is remembered for the picture', () => {
  localStorage.clear();
  const card = renderCard();
  pick('Change plates');
  fireEvent.change(screen.getByLabelText('Bar'), { target: { value: '15' } });
  pick('Use 75 kg');
  expect(card.exercise().sets[0].weight).toBe('75');
  cleanup();
  renderCard({ exercise: bench({ sets: [set({ weight: '75' })] }) });
  expect(document.querySelector('.barbell-text').textContent).toBe('Each side 25 + 5');
  localStorage.clear();
});

test('a weight the plates cannot make, or over 1,000 kg, says so in the sheet', () => {
  renderCard();
  pick('Change plates');
  const type = (value) =>
    fireEvent.change(screen.getByLabelText('Weight (kg)'), { target: { value } });
  type('61');
  expect(screen.getByRole('status').textContent).toBe(
    'Each side: 20 That makes 60 kg, the closest these plates get.',
  );
  type('1200');
  expect(screen.getByRole('status').textContent).toBe('Weight must be 0 to 1,000 kg.');
  expect(screen.getByRole('button', { name: /^Use / }).disabled).toBe(true);
});

test('Remove exercise is in the ⋯ menu; Plates only for a barbell; Done just closes', () => {
  let card = renderCard({ exercise: bench({ name: 'Dumbbell Fly', equipment: 'dumbbell' }) });
  more('Dumbbell Fly');
  expect(screen.queryByRole('button', { name: 'Plates' })).toBeNull();
  pick('Done');
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(card.onRemove).not.toHaveBeenCalled();
  cleanup();
  card = renderCard();
  more('Bench press');
  pick('Remove exercise');
  expect(card.onRemove).toHaveBeenCalledTimes(1);
});

test("Add warm-up sets works from the first working set's weight, before it", () => {
  const offered = () => {
    more();
    return !!screen.queryByRole('button', { name: 'Add warm-up sets' });
  };
  renderCard({ exercise: bench({ previous: [] }) });
  expect(offered(), 'no weight yet').toBe(false);
  cleanup();
  renderCard();
  expect(offered(), '80 kg from last time').toBe(true);
  cleanup();
  renderCard({ exercise: bench({ sets: [set({ weight: '80', reps: '8', done: true }), set()] }) });
  expect(offered(), 'the first set is ticked').toBe(false);
  cleanup();
  const card = renderCard({
    exercise: bench({ previous: [], sets: [set({ weight: '100' }), set()] }),
  });
  more();
  pick('Add warm-up sets');
  expect(card.exercise().sets.map((s) => [s.type, s.weight, s.reps])).toEqual([
    ['warmup', '20', '10'],
    ['warmup', '40', '5'],
    ['warmup', '60', '3'],
    ['warmup', '80', '2'],
    [undefined, '100', ''],
    [undefined, '', ''],
  ]);
});

test("a set's number opens its type: the one it has says Now, and a tap changes it", () => {
  const card = renderCard();
  openSet('1');
  expect(screen.getByRole('dialog', { name: 'Set 1' })).toBeTruthy();
  expect(screen.getByRole('button', { name: /^Normal set/ }).textContent).toBe('Normal setNow');
  pick(/^Drop set/);
  expect(card.exercise().sets.map((s) => s.type)).toEqual(['drop', undefined]);
  expect(screen.queryByRole('dialog')).toBeNull();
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
  expect(screen.getByText('Added weight goes in +kg')).toBeTruthy();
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

test('a removed set can be put back for 5 seconds', () => {
  vi.useFakeTimers();
  const card = renderCard({ exercise: bench({ sets: [set({ reps: '5' }), set({ reps: '6' })] }) });
  removeSet('1');
  expect(card.exercise().sets.map((s) => s.reps)).toEqual(['6']);
  const undo = screen.getByRole('button', { name: 'Undo removing set 1' });
  expect(document.activeElement, 'focus moves to Undo').toBe(undo);
  fireEvent.click(undo);
  expect(card.exercise().sets.map((s) => s.reps)).toEqual(['5', '6']);
  expect(card.exercise().previous).toEqual(bench().previous);

  removeSet('2');
  expect(screen.getByRole('button', { name: 'Undo removing set 2' })).toBeTruthy();
  act(() => vi.advanceTimersByTime(5000));
  expect(screen.queryByRole('button', { name: /^Undo/ })).toBeNull();
  vi.useRealTimers();
});

test("turning Unilateral on or adding warm-ups drops a pending Undo: its set's row and place are gone", () => {
  const lunge = bench({ name: 'Dumbbell Lunges', equipment: 'dumbbell' });
  renderCard({ exercise: lunge });
  removeSet('1');
  expect(screen.getByRole('button', { name: 'Undo removing set 1' })).toBeTruthy();
  fireEvent.click(screen.getByRole('checkbox', { name: 'Unilateral' }));
  expect(screen.queryByRole('button', { name: /^Undo/ })).toBeNull();
  cleanup();

  renderCard();
  removeSet('2');
  expect(screen.getByRole('button', { name: 'Undo removing set 2' })).toBeTruthy();
  more();
  pick('Add warm-up sets');
  expect(screen.queryByRole('button', { name: /^Undo/ })).toBeNull();
});

test('a barbell is drawn loaded for the next set, with its plates in words', () => {
  const line = () => document.querySelector('.barbell-text')?.textContent;
  // 80 kg on a 20 kg bar: 30 a side
  renderCard({
    exercise: bench({ sets: [set({ weight: '60', done: true }), set({ weight: '80' })] }),
  });
  expect(line()).toBe('Each side 25 + 5');
  expect([...document.querySelectorAll('.barbell-plate')].map((p) => p.className)).toEqual([
    'barbell-plate red',
    'barbell-plate white',
  ]);
  cleanup();
  renderCard({ exercise: bench({ sets: [set({ weight: '20' })] }) });
  expect(line()).toBe('Just the bar');
  cleanup();
  renderCard({ exercise: bench({ previous: [], sets: [set()] }) });
  expect(line()).toBe('Type a weight to see the plates');
  cleanup();
  renderCard({ exercise: bench({ equipment: 'dumbbell' }) });
  expect(document.querySelector('.barbell'), 'not for dumbbells').toBeNull();
});

test('every plate in both units can be drawn', () => {
  for (const [unit, weight] of [
    ['kg', '177.5'],
    ['lb', '290'],
  ]) {
    renderCard({ unit, exercise: bench({ sets: [set({ weight })] }) });
    expect(document.querySelectorAll('.barbell-plate').length).toBeGreaterThan(2);
    cleanup();
  }
});

test('the set to do now is picked out, but not in a workout typed in afterwards; a PR shows as New best', () => {
  const exercise = bench({
    sets: [set({ weight: '100', reps: '5', done: true, pr: true }), set()],
  });
  const rows = () =>
    [...document.querySelectorAll('.set-table tbody tr')].map((row) => row.className);
  renderCard({ exercise });
  expect(rows()).toEqual(['done pr', 'now']);
  expect(screen.getByText('New best: 100 kg for 5')).toBeTruthy();
  cleanup();
  renderCard({ exercise, past: true });
  expect(rows()).toEqual(['done pr', '']);
});

test("a closed exercise says its sets and last time's first working set, then Done", () => {
  const row = (o) => {
    render(<ExerciseRow exercise={bench(o)} unit="kg" onOpen={vi.fn()} />);
    const text = screen.getByRole('button').textContent.replace('\u00a0', ' ');
    const pips = document.querySelectorAll('.set-pips .done').length;
    cleanup();
    return [text, pips];
  };
  const previous = [
    { weightKg: 40, reps: 5, type: 'warmup' },
    { weightKg: 80, reps: 8 },
  ];
  expect(row({ previous })).toEqual(['Bench press 2 sets, last 80 × 8', 0]);
  expect(row({ previous: [], sets: [set({ done: true }), set()] })).toEqual([
    'Bench press 2 sets, 1 done',
    1,
  ]);
  expect(row({ sets: [set({ done: true })] })).toEqual(['Bench press Done', 1]);
  expect(row({ name: 'Dips', equipment: 'body only', previous: [previous[1]] })[0]).toBe(
    'Dips 2 sets, last +80 × 8',
  );
});
