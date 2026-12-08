import { fireEvent, render, screen } from '@testing-library/react';
import { expect, test, vi } from 'vitest';
import { loadLibrary } from './exerciseCache';
import ExercisePicker from './ExercisePicker';

vi.mock('./exerciseCache', () => ({ loadLibrary: vi.fn(() => new Promise(() => {})) }));
vi.mock('./api', () => ({ getRecentExercises: vi.fn(() => Promise.resolve([3, 9, 1])) }));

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
