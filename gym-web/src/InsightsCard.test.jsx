import { fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, expect, test, vi } from 'vitest';
import { getInsights } from './api';
import InsightsCard from './InsightsCard';
import useLoad, { forgetLoads } from './useLoad';

vi.mock('./api', () => ({ getInsights: vi.fn(), getPlusPrice: vi.fn(() => Promise.resolve()) }));

// As ProgressPage loads it
function Card({ plus }) {
  const insights = useLoad(() => getInsights('t'), [], `insights-${plus}`);
  return <InsightsCard token="t" insights={insights} />;
}

const none = { foodDays: 0, workouts: 0, avgKcal: null, avgProteinG: null, sets: null };
const week = (avgKcal, sets) => ({ foodDays: 5, workouts: 3, avgKcal, avgProteinG: 120, sets });
const answer = (rows, last = none, more = { lifts: [], profile: null }) => ({
  weeks: [...Array(15 - rows.length).fill(none), ...rows, last],
  ...more,
});
const FREE = { lifts: null, profile: null };

beforeEach(() => {
  forgetLoads();
  getInsights.mockReset();
});

test('counts the weeks up to enough, for a free member too', async () => {
  const last = { ...none, foodDays: 2, workouts: 1 };
  getInsights.mockResolvedValue(answer(Array(3).fill(week(null, null)), last, FREE));
  render(<Card plus={false} />);
  expect(await screen.findByText('3 of 6 weeks so far')).toBeTruthy();
  expect(screen.getAllByRole('listitem').map((li) => li.textContent)).toEqual([
    'done',
    'done',
    'done',
    '4this week',
    '5to come',
    '6to come',
  ]);
  expect(screen.getByText(/2 more days of food and it counts/)).toBeTruthy();
  expect(screen.queryByRole('button')).toBeNull();
});

test('a free member with enough weeks is offered Plus, and getting it loads the patterns', async () => {
  getInsights.mockResolvedValue(answer(Array(6).fill(week(null, null)), none, FREE));
  const card = render(<Card plus={false} />);
  expect(await screen.findByText("What's working is part of Repnetic Plus.")).toBeTruthy();
  getInsights.mockResolvedValue(
    answer([...Array(3).fill(week(2500, 52)), ...Array(3).fill(week(1900, 41))]),
  );
  card.rerender(<Card plus />);
  const title = await screen.findByRole('heading', { level: 3 });
  expect(title.textContent).toMatch(/^You did more sets in weeks you averaged 2.200 kcal or more$/);
  const rows = within(title.parentElement)
    .getAllByRole('definition')
    .map((d) => d.textContent);
  expect(rows.filter(Boolean)).toEqual(['52\u00a0sets', '41\u00a0sets']);
  expect(screen.getByText(/patterns, not proof/)).toBeTruthy();
});

test('one pattern shows, and the rest behind Show all', async () => {
  const more = { ...week(2500, 52), foodDays: 7 };
  const less = { ...week(1900, 41), foodDays: 4 };
  getInsights.mockResolvedValue(answer([...Array(3).fill(more), ...Array(3).fill(less)]));
  render(<Card plus />);
  fireEvent.click(await screen.findByRole('button', { name: 'Show all 2' }));
  expect(screen.getAllByRole('heading', { level: 3 })).toHaveLength(2);
  fireEvent.click(screen.getByRole('button', { name: 'Show less' }));
  expect(screen.getAllByRole('heading', { level: 3 })).toHaveLength(1);
});

test('says so when nothing stands out', async () => {
  getInsights.mockResolvedValue(answer(Array(8).fill(week(2000, 40))));
  render(<Card plus />);
  expect(await screen.findByText('Nothing stands out yet')).toBeTruthy();
  expect(screen.getByText(/from the 8 weeks you logged both/)).toBeTruthy();
});

test('a failed load can be tried again', async () => {
  getInsights.mockRejectedValueOnce(new Error('500'));
  getInsights.mockResolvedValue(answer([]));
  render(<Card plus />);
  expect((await screen.findByRole('alert')).textContent).toBe(
    "Couldn't load what's working. Check your signal and try again.",
  );
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
  expect(await screen.findByText('0 of 6 weeks so far')).toBeTruthy();
});
