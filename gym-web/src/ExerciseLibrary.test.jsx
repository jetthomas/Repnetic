import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { expect, test, vi } from 'vitest';
import { deleteMyExercise, getExercises } from './api';
import ExerciseLibrary from './ExerciseLibrary';

const exercise = (id, name, mine) => ({
  id,
  name,
  equipment: null,
  primaryMuscles: ['biceps'],
  secondaryMuscles: [],
  mine,
});
vi.mock('./api', () => ({
  getExercises: vi.fn(() =>
    Promise.resolve([exercise(1, 'Barbell Curl', false), exercise(9, 'My curl', true)]),
  ),
  deleteMyExercise: vi.fn(),
}));

async function deleteMine() {
  render(<ExerciseLibrary token="t" mine plus />);
  fireEvent.click(await screen.findByRole('button', { name: /My curl/ }));
  fireEvent.click(screen.getByRole('button', { name: 'Delete exercise' }));
  const dialog = within(screen.getByRole('dialog'));
  await act(async () => fireEvent.click(dialog.getByRole('button', { name: 'Delete' })));
}

test('deleting one of my exercises goes back to the list and loads it again', async () => {
  deleteMyExercise.mockResolvedValueOnce();
  await deleteMine();
  expect(deleteMyExercise).toHaveBeenCalledWith('t', 9);
  expect(getExercises).toHaveBeenCalledTimes(2);
  expect(screen.queryByRole('alert')).toBeNull();
});

test('a delete that fails says why, on the list', async () => {
  const why = "This exercise is in a logged workout, so it can't be deleted.";
  deleteMyExercise.mockRejectedValueOnce(new Error(why));
  await deleteMine();
  expect(screen.getByRole('alert').textContent).toBe(why);
  expect(screen.getByRole('button', { name: /My curl/ })).toBeTruthy();
  expect(getExercises).toHaveBeenCalledTimes(1);
});

test('a second delete waits for the first instead of being dropped', async () => {
  const mine = [exercise(9, 'My curl', true), exercise(10, 'My row', true)];
  getExercises.mockResolvedValueOnce(mine);
  let finish;
  deleteMyExercise.mockReturnValueOnce(new Promise((r) => (finish = r)));
  await deleteMine(); // My curl's delete is still going
  fireEvent.click(screen.getByRole('button', { name: /My row/ }));
  fireEvent.click(screen.getByRole('button', { name: 'Delete exercise' }));
  const yes = within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete' });
  expect(yes.disabled).toBe(true);
  await act(async () => finish());
  expect(yes.disabled).toBe(false);
  deleteMyExercise.mockResolvedValueOnce();
  await act(async () => fireEvent.click(yes));
  expect(deleteMyExercise.mock.calls).toEqual([
    ['t', 9],
    ['t', 10],
  ]);
});
