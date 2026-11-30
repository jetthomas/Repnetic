import { render, screen } from '@testing-library/react';
import { expect, test, vi } from 'vitest';
import { getWeights } from './api';
import { addDays, dayKey } from './week';
import WeightCard from './WeightCard';

vi.mock('./api', () => ({ getWeights: vi.fn(), logWeight: vi.fn() }));

const today = dayKey(new Date());
const weighedOn = (...days) =>
  getWeights.mockResolvedValue(days.map((day, i) => ({ date: day, kg: 80 - i })));
const card = (props) => render(<WeightCard token="t" date={today} isToday {...props} />);

test("with the default of every day, today's weigh-in is due until it's logged", async () => {
  weighedOn(addDays(today, -1));
  card();
  expect(await screen.findByText('Weigh-in due today · every day')).toBeTruthy();
});

test('every 3 days: the card says when the next weigh-in is, and once it has come', async () => {
  localStorage.setItem('weigh-in-every', '3');
  weighedOn(addDays(today, -5), addDays(today, -1));
  const { unmount } = card();
  expect(await screen.findByText(/^Next weigh-in .* · every 3 days$/)).toBeTruthy();
  unmount();
  weighedOn(addDays(today, -3));
  card();
  expect(await screen.findByText('Weigh-in due today · every 3 days')).toBeTruthy();
});

test('another day, or before any weigh-in, there is no due line', async () => {
  weighedOn(addDays(today, -5));
  const { unmount } = card({ date: addDays(today, -2), isToday: false });
  await screen.findByText(/Weight on/);
  expect(screen.queryByText(/weigh-in/i)).toBeNull();
  unmount();
  weighedOn();
  card();
  await screen.findByText(/two different days/);
  expect(screen.queryByText(/Weigh-in due|Next weigh-in/)).toBeNull();
});
