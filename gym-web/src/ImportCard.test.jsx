import { fireEvent, render, screen } from '@testing-library/react';
import { expect, test, vi } from 'vitest';
import { getExercises, importWorkout } from './api';
import ImportCard from './ImportCard';
import { EXAMPLE_CSV, LAYOUTS } from './importCsv';

vi.mock('./api', () => ({ getExercises: vi.fn(), importWorkout: vi.fn() }));

test('the help lists every column each file layout reads', () => {
  render(<ImportCard token="t" />);
  const help = screen.getByText('What the file should look like').closest('details').textContent;
  for (const layout of LAYOUTS) {
    const read = new Set();
    layout.read((column) => {
      read.add(column);
      return '';
    });
    for (const column of read) expect(help.toLowerCase()).toContain(column);
  }
});

test('the example file shows exactly the text that importCsv.test.js imports', () => {
  render(<ImportCard token="t" />);
  expect(screen.getByLabelText('Example CSV file').textContent).toBe(EXAMPLE_CSV);
});

test('while it saves, Import is the progress bar, and the card moves on once it is full', async () => {
  getExercises.mockResolvedValue([{ id: 1, name: 'Bench Press' }]);
  let finish;
  importWorkout.mockReturnValue(new Promise((resolve) => (finish = resolve)));
  const { container } = render(<ImportCard token="t" />);
  const file = new File([EXAMPLE_CSV], 'workouts.csv', { type: 'text/csv' });
  fireEvent.change(container.querySelector('input[type="file"]'), { target: { files: [file] } });
  const button = await screen.findByRole('button', { name: 'Import' });
  expect(button.style.getPropertyValue('--done')).toBe('100%'); // idle: a plain white button

  fireEvent.click(button);
  const bar = await screen.findByRole('button', { name: 'Saving 0 of 1…' });
  expect(bar.style.getPropertyValue('--done')).toBe('0%');
  finish({});
  expect(await screen.findByRole('button', { name: 'Saving 1 of 1…' })).toBe(bar);
  expect(bar.style.getPropertyValue('--done')).toBe('100%');
  expect(await screen.findByText(/Done: 1 workouts/)).toBeTruthy();
});
