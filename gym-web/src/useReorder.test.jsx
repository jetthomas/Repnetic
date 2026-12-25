import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, expect, test, vi } from 'vitest';
import RoutineEditor from './RoutineEditor';

vi.mock('./api', () => ({ getExercises: vi.fn(() => Promise.resolve([])) }));
// The fake browser lays nothing out: every row measures 0, and useReorder's own 48px a row does the rest
beforeEach(() => vi.stubGlobal('scrollBy', vi.fn()));

const token = `x.${btoa(JSON.stringify({ sub: '7' }))}.y`;
// Squat, Deadlift + Row as a superset, Curl
const exercises = ['Squat', 'Deadlift', 'Row', 'Curl'].map((name, i) => ({
  exerciseId: i + 1,
  name,
  sets: 3,
  reps: 8,
  weightKg: 40 + i,
  rir: null,
  supersetWithNext: name === 'Deadlift',
}));
const editor = (list = exercises) => {
  const save = vi.fn(() => Promise.resolve());
  render(
    <RoutineEditor
      token={token}
      routine={{ id: 9, name: 'A', exercises: list }}
      save={save}
      onSaved={vi.fn()}
    />,
  );
  return save;
};
const order = () =>
  [...document.querySelectorAll('.routine-item .row-text')].map((e) => e.textContent).join(' ');
const handle = (name) => screen.getByRole('button', { name: `Move ${name}` });
const finger = (clientY, pointerId = 1) => ({ clientY, pointerId, button: 0 });
const pickUp = (name) => fireEvent.pointerDown(handle(name), finger(300));
const lifted = () => !!document.querySelector('.lifted');

test('an exercise dragged down two rows lands there, with its numbers, and is saved there', async () => {
  const save = editor();
  pickUp('Squat');
  expect(lifted()).toBe(true);
  fireEvent.pointerMove(document, finger(300 + 2 * 48));
  // Nothing has moved in the routine yet: the others have only made room
  expect(order()).toBe('Squat Deadlift Row Curl');
  expect(document.querySelectorAll('.routine-item')[1].style.translate).toBe('0px -48px');
  fireEvent.pointerUp(document, finger(300 + 2 * 48));
  expect(lifted()).toBe(false);
  expect(order()).toBe('Deadlift Row Squat Curl');
  expect(document.querySelectorAll('.routine-item')[1].style.translate, 'no gap left').toBe('');
  expect(screen.getByRole('status').textContent).toBe('Squat is now 3 of 4');
  fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
  await waitFor(() => expect(save).toHaveBeenCalled());
  expect(
    save.mock.calls[0][0].exercises.map((e) => [e.exerciseId, e.weightKg, e.supersetWithNext]),
  ).toEqual([
    [2, 41, true],
    [3, 42, false],
    [1, 40, false],
    [4, 43, false],
  ]);
});

test('a superset is dragged whole, by either of its exercises, and never split by another', () => {
  editor();
  pickUp('Row');
  expect([...document.querySelectorAll('.held .row-text')].map((e) => e.textContent)).toEqual([
    'Deadlift',
    'Row',
  ]);
  fireEvent.pointerMove(document, finger(300 - 48));
  fireEvent.pointerUp(document, finger(300 - 48));
  expect(order()).toBe('Deadlift Row Squat Curl');
  // One row up is between the two: it goes to the nearer side of them instead
  pickUp('Squat');
  fireEvent.pointerMove(document, finger(300 - 60));
  fireEvent.pointerUp(document, finger(300 - 60));
  expect(order()).toBe('Squat Deadlift Row Curl');
});

test('Escape puts it back, and a second finger neither moves nor drops it', () => {
  editor();
  pickUp('Squat');
  fireEvent.pointerMove(document, finger(600, 2));
  fireEvent.pointerUp(document, finger(600, 2));
  expect(lifted(), 'still held by the first').toBe(true);
  fireEvent.pointerMove(document, finger(600));
  fireEvent.keyDown(document, { key: 'Escape' });
  expect(lifted()).toBe(false);
  expect(order()).toBe('Squat Deadlift Row Curl');
  expect(screen.getByRole('status').textContent, 'nothing moved, nothing said').toBe('');
});

test('the arrow keys on a handle move it too, and the handle keeps the focus', () => {
  editor();
  fireEvent.keyDown(handle('Curl'), { key: 'ArrowUp' });
  expect(order(), 'past the whole superset').toBe('Squat Curl Deadlift Row');
  expect(document.activeElement).toBe(handle('Curl'));
  fireEvent.keyDown(handle('Squat'), { key: 'ArrowUp' });
  expect(order(), 'already first').toBe('Squat Curl Deadlift Row');
});

test('an exercise on its own has nothing to be dragged past, so no handle', () => {
  editor(exercises.slice(0, 1));
  expect(screen.queryByRole('button', { name: 'Move Squat' })).toBeNull();
});
