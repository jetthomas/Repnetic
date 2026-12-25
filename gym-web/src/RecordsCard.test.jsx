import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { getProgress, getRecords } from './api';
import RecordsCard from './RecordsCard';
import useLoad, { forgetLoads } from './useLoad';

vi.mock('./api', () => ({
  getRecords: vi.fn(),
  getProgress: vi.fn(),
  getPlusPrice: vi.fn(() => Promise.resolve()),
}));

// As ProgressPage loads it
function Card(props) {
  const records = useLoad(() => getRecords('t'), [], 'records');
  return <RecordsCard {...props} records={records} />;
}

const ago = (days) => new Date(Date.now() - days * 86400e3).toISOString();
const record = (exerciseId, name, days, more) => ({
  exerciseId,
  name,
  equipment: 'barbell',
  at: ago(days),
  est1rmKg: 101.7,
  reps: null,
  beatEarlier: true,
  heaviest: { weightKg: 90, reps: 2, at: ago(days + 30) },
  ...more,
});
const pullUp = record(2, 'Pull-up', 5, {
  equipment: 'body only',
  est1rmKg: null,
  reps: 14,
  heaviest: { weightKg: 15, reps: 6, at: ago(20) },
});
const four = [
  record(1, 'Bench press', 2),
  pullUp,
  record(3, 'Squat', 6, { beatEarlier: false }),
  record(4, 'Barbell row', 8),
];
const row = (name) => screen.findByRole('button', { name: new RegExp(`^${name}`) });

beforeEach(() => forgetLoads());
afterEach(() => localStorage.clear());

test('three to start with; New is for a week, and only a record that beat an earlier one', async () => {
  getRecords.mockResolvedValue(four);
  render(<Card token="t" plus />);
  expect((await row('Bench press')).textContent).toMatch(/^Bench pressNew, .*102 kg$/);
  expect((await row('Pull-up')).textContent).toMatch(/New, .*14 reps$/);
  expect((await row('Squat')).textContent, 'a first time').not.toContain('New');
  expect(screen.queryByText('Barbell row')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Show all 4' }));
  expect((await row('Barbell row')).textContent, '8 days ago').not.toContain('New');
  fireEvent.click(screen.getByRole('button', { name: 'Show fewer' }));
  expect(screen.queryByText('Barbell row')).toBeNull();
});

test('a row opens to its heaviest set and a chart of what its record is in, one at a time', async () => {
  getRecords.mockResolvedValue(four);
  getProgress.mockResolvedValue([
    { at: ago(30), est1rmKg: 80, reps: 10 },
    { at: ago(20), est1rmKg: 96, reps: null }, // only sets with weight added
    { at: ago(12), est1rmKg: 88, reps: 11 },
    { at: ago(5), est1rmKg: 90, reps: 14 },
  ]);
  localStorage.setItem('weight-unit', 'lb');
  render(<Card token="t" plus />);
  const bench = await row('Bench press');
  expect(bench.textContent).toContain('224 lb');
  fireEvent.click(bench);
  expect(
    await screen.findByText(/^Best each workout: .*176 lb; .*212 lb; .*198 lb\.$/),
  ).toBeTruthy();
  expect(screen.getByText(/^Heaviest set 198\.4 lb × 2 on /)).toBeTruthy();
  fireEvent.click(await row('Pull-up'));
  expect(bench.getAttribute('aria-expanded')).toBe('false');
  expect(await screen.findByText(/, 10 reps; .*, 11 reps; .*, 14 reps\.$/)).toBeTruthy();
  expect(screen.getByText(/^Heaviest set \+33\.1 lb × 6 on /)).toBeTruthy();
  fireEvent.click(await row('Pull-up'));
  expect(screen.queryByText(/^Heaviest set/)).toBeNull();
});

test('without Plus the list and heaviest set show, and the chart is never asked for', async () => {
  getRecords.mockResolvedValue(four);
  getProgress.mockClear();
  render(<Card token="t" plus={false} />);
  fireEvent.click(await row('Bench press'));
  expect(screen.getByText(/^Heaviest set 90 kg × 2 on /)).toBeTruthy();
  expect(screen.getByText('This chart is part of Repnetic Plus.')).toBeTruthy();
  expect(getProgress).not.toHaveBeenCalled();
});

test('too few workouts, nothing logged and a failed load each say what to do', async () => {
  getRecords.mockResolvedValue([pullUp]);
  getProgress.mockResolvedValue([{ at: ago(5), est1rmKg: 90, reps: 14 }]);
  const first = render(<Card token="t" plus />);
  fireEvent.click(await row('Pull-up'));
  expect(await screen.findByText('Log it in 3 workouts to see its chart.')).toBeTruthy();
  expect(screen.queryByRole('button', { name: /^Show all/ })).toBeNull();
  first.unmount();

  forgetLoads();
  getRecords.mockResolvedValue([]);
  const none = render(<Card token="t" plus />);
  expect(await screen.findByText(/once you finish a workout/)).toBeTruthy();
  none.unmount();

  forgetLoads();
  getRecords.mockRejectedValueOnce(new Error('no')).mockResolvedValue(four);
  render(<Card token="t" plus />);
  fireEvent.click(await screen.findByRole('button', { name: 'Try again' }));
  expect(await row('Bench press')).toBeTruthy();
});
