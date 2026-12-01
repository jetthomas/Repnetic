import { render, screen } from '@testing-library/react';
import { expect, test, vi } from 'vitest';
import ExercisePicker from './ExercisePicker';

vi.mock('./exerciseCache', () => ({ loadLibrary: vi.fn(() => new Promise(() => {})) }));

test('opening it puts the cursor in the search box, not on Close', () => {
  // As a browser does: showModal() focuses the dialog's first button
  vi.spyOn(HTMLDialogElement.prototype, 'showModal').mockImplementation(function () {
    this.open = true;
    this.querySelector('button').focus();
  });
  render(<ExercisePicker token="t" onPick={vi.fn()} onClose={vi.fn()} />);
  expect(document.activeElement).toBe(screen.getByRole('searchbox', { name: 'Search exercises' }));
});
