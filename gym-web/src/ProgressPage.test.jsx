import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, expect, test, vi } from 'vitest';
import { getInsights, getMuscles, getRecords } from './api';
import ProgressPage from './ProgressPage';
import { forgetLoads } from './useLoad';

vi.mock('./api', () => ({
  getInsights: vi.fn(),
  getMuscles: vi.fn(),
  getRecords: vi.fn(),
  getYear: vi.fn(() => Promise.resolve({ workouts: [] })),
  getPlusPrice: vi.fn(() => Promise.resolve()),
}));

const token = `x.${btoa(JSON.stringify({ sub: '7' }))}.y`;
const week = { foodDays: 0, workouts: 0, avgKcal: null, avgProteinG: null, sets: null };
const weeks = (workouts) => [...Array(15).fill(week), { ...week, workouts }];
const bench = { exerciseId: 1, name: 'Bench', at: '2026-12-20T08:00:00Z', est1rmKg: 100 };
const both = { workout: true, calories: true };
const headings = () => screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent);

beforeEach(() => {
  forgetLoads();
  localStorage.clear();
  getRecords.mockResolvedValue([bench]);
  getInsights.mockResolvedValue({ weeks: weeks(2), lifts: [], profile: null });
  getMuscles.mockResolvedValue([{ muscle: 'chest', sets: 60 }]);
});

test('Plus: one muscles card, as sets a week against the target', async () => {
  getMuscles.mockResolvedValueOnce([{ muscle: 'chest', sets: 12 }]);
  render(<ProgressPage token={token} plus tabs={both} />);
  expect((await screen.findByText('On target')).parentElement.textContent).toBe('chestOn target');
  expect(headings()).toEqual([
    'Your lifts',
    'Personal records',
    "What's working",
    'Muscles trained',
  ]);
  fireEvent.change(screen.getByLabelText('Days to show'), { target: { value: '90' } });
  // 60 in 90 days
  expect(await screen.findByText('5.5 to go')).toBeTruthy();
  expect(screen.getByText(/^Sets a week, on average over the last 90 days/)).toBeTruthy();
  expect(getMuscles).toHaveBeenLastCalledWith(token, 90);
});

test('free: plain counts for up to 30 days, and one card for Plus at the end', async () => {
  getInsights.mockResolvedValue({ weeks: weeks(2), lifts: null, profile: null });
  render(<ProgressPage token={token} plus={false} tabs={both} />);
  expect(await screen.findByText('60')).toBeTruthy();
  expect(headings()).toEqual(['Personal records', 'Muscles trained', 'See more with Plus']);
  expect(screen.getAllByRole('option').map((o) => o.value)).toEqual(['7', '30']);
  expect(screen.getAllByRole('button', { name: 'Upgrade to Plus' })).toHaveLength(1);
});

test('before a first workout: how it starts, and nothing to buy', async () => {
  getRecords.mockResolvedValue([]);
  getInsights.mockResolvedValue({ weeks: weeks(0), lifts: null, profile: null });
  const open = vi.fn();
  render(<ProgressPage token={token} plus={false} tabs={both} onOpenWorkout={open} />);
  await screen.findByText('Your progress starts with your first workout');
  expect(screen.queryByText(/Plus/)).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Start workout' }));
  expect(open).toHaveBeenCalled();
  // The next visit: at once, not the cards of someone who has trained
  cleanup();
  forgetLoads();
  render(<ProgressPage token={token} plus={false} tabs={both} />);
  expect(screen.getByText('Your progress starts with your first workout')).toBeTruthy();
  expect(await screen.findByText('Your progress starts with your first workout')).toBeTruthy();
});

test('a workout with no record in it is still a first workout done', async () => {
  getRecords.mockResolvedValue([]);
  render(<ProgressPage token={token} plus tabs={both} />);
  expect(await screen.findByText(/once you finish a workout/)).toBeTruthy();
  expect(await screen.findByText('Muscles trained')).toBeTruthy();
});
