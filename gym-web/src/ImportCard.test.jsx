import { fireEvent, render, screen } from '@testing-library/react';
import { expect, test, vi } from 'vitest';
import {
  addFoods,
  getExercises,
  getExport,
  importWorkouts,
  logMeasurement,
  logWeight,
  setWater,
} from './api';
import toCsv from './exportCsv';
import ImportCard from './ImportCard';
import { EXAMPLE_CSV, LAYOUTS } from './importCsv';
import { dayKey } from './week';

vi.mock('./api', () => ({
  addFoods: vi.fn(() => Promise.resolve()),
  getExercises: vi.fn(),
  getExport: vi.fn(),
  importWorkouts: vi.fn(),
  logMeasurement: vi.fn(() => Promise.resolve()),
  logWeight: vi.fn(() => Promise.resolve()),
  setWater: vi.fn(() => Promise.resolve()),
  IMPORT_BATCH: 2,
}));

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

// Repnetic's own export: yesterday's push day, two foods, a weigh-in, water and a waist
const yesterday = new Date(Date.now() - 24 * 60 * 60 * 1000);
const day = dayKey(yesterday);
const eaten = (meal, name) => ({
  date: day,
  meal,
  name,
  kcal: 400,
  proteinG: 20,
  carbsG: 50,
  fatG: 10,
});
const all = {
  workouts: [
    {
      name: 'Push day',
      date: yesterday.toISOString(),
      durationSec: 3600,
      notes: null,
      exercises: [
        {
          name: 'Bench Press',
          supersetWithNext: false,
          notes: 'Pause',
          sets: [{ weightKg: 80, reps: 8, rir: null, side: null, type: null, bodyWeightKg: null }],
        },
      ],
    },
  ],
  food: [eaten('breakfast', 'Oats'), eaten('lunch', 'Soup')],
  bodyWeights: [{ date: day, kg: 80 }],
  water: [{ date: day, ml: 1500 }],
  measurements: [{ date: day, part: 'waist', cm: 82 }],
};
const choose = async (data) => {
  getExercises.mockResolvedValue([{ id: 1, name: 'Bench Press' }]);
  importWorkouts.mockReset();
  importWorkouts.mockResolvedValue({});
  const { container } = render(<ImportCard token="t" />);
  const file = new File([toCsv(data)], 'repnetic-export.csv', { type: 'text/csv' });
  fireEvent.change(container.querySelector('input[type="file"]'), { target: { files: [file] } });
  return screen.findByRole('button', { name: 'Import' });
};
const nothing = { workouts: [], food: [], bodyWeights: [], water: [], measurements: [] };

test("Repnetic's own export brings back every section, with no unit to pick", async () => {
  getExport.mockResolvedValue(nothing);
  const button = await choose(all);
  expect(
    screen.getByText(/^1 workout, .*Also 2 foods, 1 weigh-in, 1 day of water, 1 measurement\.$/),
  ).toBeTruthy();
  expect(screen.queryByText('Weights in this file are in')).toBeNull();
  fireEvent.click(button);
  expect(
    await screen.findByText('Added 1 workout, 2 foods, 1 weigh-in, 1 day of water, 1 measurement.'),
  ).toBeTruthy();
  expect(importWorkouts.mock.calls[0][1][0].exercises[0].notes).toBe('Pause');
  expect(addFoods.mock.calls.map(([, m]) => [m.meal, m.foods[0].name])).toEqual([
    ['breakfast', 'Oats'],
    ['lunch', 'Soup'],
  ]);
  expect(logWeight).toHaveBeenCalledWith('t', day, 80);
  expect(setWater).toHaveBeenCalledWith('t', day, 1500);
  expect(logMeasurement).toHaveBeenCalledWith('t', day, 'waist', 82);
});

test('into the account it came from, nothing goes in twice', async () => {
  addFoods.mockClear();
  getExport.mockResolvedValue(all);
  fireEvent.click(await choose(all));
  expect(await screen.findByText('Nothing new to add. 6 already in your account.')).toBeTruthy();
  expect(importWorkouts).not.toHaveBeenCalled();
  expect(addFoods).not.toHaveBeenCalled();
});

test('with only food in it there are no exercises to check; if the account cannot be read nothing is sent', async () => {
  getExport.mockRejectedValue(new Error('No connection.'));
  const button = await choose({ ...nothing, food: all.food });
  expect(screen.getByText('2 foods.')).toBeTruthy();
  expect(screen.queryByRole('heading', { name: /Exercises/ })).toBeNull();
  addFoods.mockClear();
  fireEvent.click(button);
  expect(await screen.findByText('No connection.')).toBeTruthy();
  expect(addFoods).not.toHaveBeenCalled();
  expect(screen.getByRole('button', { name: 'Import' }).disabled).toBe(false);
});
