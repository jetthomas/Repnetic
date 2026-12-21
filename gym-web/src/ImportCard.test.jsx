import { fireEvent, render, screen } from '@testing-library/react';
import { expect, test, vi } from 'vitest';
import { getExercises, importWorkouts } from './api';
import ImportCard from './ImportCard';
import { EXAMPLE_CSV, LAYOUTS } from './importCsv';

vi.mock('./api', () => ({ getExercises: vi.fn(), importWorkouts: vi.fn(), IMPORT_BATCH: 2 }));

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
  importWorkouts.mockReturnValue(new Promise((resolve) => (finish = resolve)));
  const { container } = render(<ImportCard token="t" />);
  const file = new File([EXAMPLE_CSV], 'workouts.csv', { type: 'text/csv' });
  fireEvent.change(container.querySelector('input[type="file"]'), { target: { files: [file] } });
  const button = await screen.findByRole('button', { name: 'Import' });
  expect(button.style.getPropertyValue('--done')).toBe('100%'); // idle: a plain white button

  fireEvent.click(button);
  const bar = await screen.findByRole('button', { name: 'Saving 0%…' });
  expect(bar.style.getPropertyValue('--done')).toBe('0%');
  finish({});
  expect(await screen.findByRole('button', { name: 'Saving 100%…' })).toBe(bar);
  expect(bar.style.getPropertyValue('--done')).toBe('100%');
  expect(await screen.findByText(/Done: 1 workouts/)).toBeTruthy();
});

const shownOf = (bar) => parseFloat(bar.style.getPropertyValue('--done'));

test('it sends the workouts a batch a request, the bar moving on with each', async () => {
  getExercises.mockResolvedValue([{ id: 1, name: 'Bench Press' }]);
  importWorkouts.mockReset();
  const answers = [];
  importWorkouts.mockImplementation(() => new Promise((resolve) => answers.push(resolve)));
  // Three workouts on three days; IMPORT_BATCH is 2 here, so two requests
  const csv = ['Date,Workout Name,Exercise Name,Set Order,Weight,Reps']
    .concat(
      ['2026-05-11', '2026-05-12', '2026-05-13'].map(
        (d) => `${d} 18:30,Push day,Bench Press,1,60,8`,
      ),
    )
    .join('\n');
  const { container } = render(<ImportCard token="t" />);
  const file = new File([csv], 'workouts.csv', { type: 'text/csv' });
  fireEvent.change(container.querySelector('input[type="file"]'), { target: { files: [file] } });
  fireEvent.click(await screen.findByRole('button', { name: 'Import' }));
  const bar = await screen.findByRole('button', { name: 'Saving 0%…' });
  expect(importWorkouts).toHaveBeenCalledTimes(1);
  expect(importWorkouts.mock.calls[0][1]).toHaveLength(2);
  // While the first batch is out, the bar creeps on, but not past the 2 of 3 it carries
  await vi.waitFor(() => expect(shownOf(bar)).toBeGreaterThan(5));
  expect(shownOf(bar)).toBeLessThan(200 / 3);
  expect(bar.textContent).toMatch(/^Saving \d+%…/);
  answers[0]({ saved: 2 });
  // Once it's saved, at least 2 of 3, and still short of full while the last one is out
  await vi.waitFor(() => expect(importWorkouts).toHaveBeenCalledTimes(2));
  await vi.waitFor(() => expect(shownOf(bar)).toBeGreaterThanOrEqual(200 / 3));
  expect(shownOf(bar)).toBeLessThan(100);
  expect(importWorkouts.mock.calls[1][1]).toHaveLength(1);
  answers[1]({ saved: 1 });
  expect(await screen.findByText(/Done: 3 workouts/)).toBeTruthy();
});
