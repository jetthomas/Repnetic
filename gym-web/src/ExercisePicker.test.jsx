import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { loadLibrary } from './exerciseCache';
import ExercisePicker from './ExercisePicker';
import { forgetLoads } from './useLoad';

vi.mock('./exerciseCache', () => ({ loadLibrary: vi.fn(() => new Promise(() => {})) }));
vi.mock('./api', () => ({
  getHowTo: vi.fn(() => Promise.resolve({ steps: ['Lie down.'] })),
  getRecentExercises: vi.fn(() => Promise.resolve([3, 9, 1])),
}));
afterEach(forgetLoads);

test('opening it puts the cursor in the search box, not on Close', () => {
  // As a browser does: showModal() focuses the dialog's first button
  vi.spyOn(HTMLDialogElement.prototype, 'showModal').mockImplementation(function () {
    this.open = true;
    this.querySelector('button').focus();
  });
  render(<ExercisePicker token="t" onPick={vi.fn()} onClose={vi.fn()} />);
  expect(document.activeElement).toBe(screen.getByRole('searchbox', { name: 'Search exercises' }));
});

test('with nothing typed, the exercises logged most recently come first, newest first', async () => {
  const exercise = (id, name) => ({ id, name, primaryMuscles: [], secondaryMuscles: [] });
  loadLibrary.mockResolvedValueOnce([
    exercise(1, 'Bench press'),
    exercise(2, 'Curl'),
    exercise(3, 'Squat'),
  ]);
  render(<ExercisePicker token="t" onPick={vi.fn()} onClose={vi.fn()} />);
  await screen.findByRole('heading', { name: 'Recent' });
  const rows = () => screen.getAllByRole('button', { name: /^(Bench press|Curl|Squat)/ });
  // 9 is no longer in the library (a deleted own exercise), so it's left out
  expect(rows().map((b) => b.textContent)).toEqual([
    'Squat',
    'Bench press',
    'Bench press',
    'Curl',
    'Squat',
  ]);
  fireEvent.change(screen.getByRole('searchbox', { name: 'Search exercises' }), {
    target: { value: 'c' },
  });
  expect(screen.queryByRole('heading', { name: 'Recent' })).toBeNull();
});

// Bench press has steps; My press, the member's own, has none
const library = [
  { id: 5, name: 'Bench press', howTo: true, primaryMuscles: ['chest'], secondaryMuscles: [] },
  { id: 6, name: 'My press', howTo: false, primaryMuscles: ['chest'], secondaryMuscles: [] },
];

test('How to shows the steps over the list; Back returns to it as it was, and the button adds it', async () => {
  loadLibrary.mockResolvedValueOnce(library);
  const [onPick, onClose] = [vi.fn(), vi.fn()];
  render(<ExercisePicker token="t" howTo="Add to routine" onPick={onPick} onClose={onClose} />);
  const search = screen.getByRole('searchbox', { name: 'Search exercises' });
  fireEvent.change(search, { target: { value: 'press' } });
  const howTo = await screen.findByRole('button', { name: 'How to do Bench press' });
  expect(screen.queryByRole('button', { name: 'How to do My press' })).toBeNull();
  const dialog = screen.getByRole('dialog');
  dialog.scrollTop = 300;
  fireEvent.click(howTo);
  expect(await screen.findByText('Lie down.')).toBeTruthy();
  expect(dialog.scrollTop).toBe(0);
  expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Back to the list' }));
  expect(screen.queryByRole('searchbox')).toBeNull();

  // Escape goes back one step, not out: the pop-up mustn't close
  expect(fireEvent(dialog, new Event('cancel', { cancelable: true }))).toBe(false);
  expect(onClose).not.toHaveBeenCalled();
  expect(screen.getByRole('searchbox').value).toBe('press');
  expect(dialog.scrollTop).toBe(300);
  expect(document.activeElement).toBe(howTo);

  // Chrome only lets a cancel be refused now and then, so the key itself is
  fireEvent.click(howTo);
  expect(fireEvent.keyDown(dialog, { key: 'Escape' })).toBe(false);
  expect(screen.getByRole('searchbox')).toBeTruthy();

  fireEvent.click(howTo);
  fireEvent.click(screen.getByRole('button', { name: 'Add to routine' }));
  expect(onPick).toHaveBeenCalledWith(library[0]);
});

test('without Plus the list has no How to, and Escape closes it', async () => {
  loadLibrary.mockResolvedValueOnce(library);
  const onClose = vi.fn();
  render(<ExercisePicker token="t" onPick={vi.fn()} onClose={onClose} />);
  await screen.findByRole('button', { name: /^Bench press/ });
  expect(screen.queryByRole('button', { name: /How to/ })).toBeNull();
  fireEvent(screen.getByRole('dialog'), new Event('cancel', { cancelable: true }));
  expect(onClose).toHaveBeenCalled();
});

test('closed by the browser itself, it is closed in the app too, so it can open again', () => {
  const onClose = vi.fn();
  render(<ExercisePicker token="t" onPick={vi.fn()} onClose={onClose} />);
  const dialog = screen.getByRole('dialog');
  fireEvent(dialog, new Event('close'));
  expect(onClose, 'still open: StrictMode reopened it').not.toHaveBeenCalled();
  dialog.open = false;
  fireEvent(dialog, new Event('close'));
  expect(onClose).toHaveBeenCalled();
});

test('for a swap it opens on the muscle, without the exercise being swapped', async () => {
  loadLibrary.mockResolvedValueOnce([
    { id: 8, name: 'Dip', primaryMuscles: ['triceps'], secondaryMuscles: ['chest'] },
    ...library,
    { id: 7, name: 'Squat', primaryMuscles: ['quadriceps'], secondaryMuscles: [] },
  ]);
  render(
    <ExercisePicker token="t" startMuscle="chest" without={5} onPick={vi.fn()} onClose={vi.fn()} />,
  );
  await screen.findByRole('button', { name: /^My press/ });
  expect(screen.getByRole('combobox', { name: 'Muscle' }).value).toBe('chest');
  expect(screen.queryByRole('button', { name: /^(Bench press|Squat)/ })).toBeNull();
  const rows = screen.getAllByRole('button', { name: /^(My press|Dip)/ });
  expect(rows[0].textContent, 'mainly for the chest: before a dip').toMatch(/^My press/);
});
