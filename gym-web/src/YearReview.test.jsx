import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, expect, test, vi } from 'vitest';
import { getYear } from './api';
import { exportCardImage } from './ExportImage';
import { forgetLoads } from './useLoad';
import YearReview from './YearReview';

vi.mock('./api', () => ({ getYear: vi.fn() }));
vi.mock('./ExportImage', () => ({ exportCardImage: vi.fn(() => Promise.resolve()) }));

// Noon here on five days, so they're the same days in any time zone
const at = (month, day) => new Date(2026, month - 1, day, 12).toISOString();
const year = {
  workouts: [at(3, 2), at(3, 10), at(3, 18), at(6, 1), at(6, 1), at(6, 3)],
  records: [at(3, 18)],
  durationSec: 6 * 3600,
  volumeKg: 45000,
  lifts: [{ name: 'Squat', est1rmKg: 130.6 }],
  muscle: 'chest',
};
const on = (month) => vi.setSystemTime(new Date(month === 1 ? 2027 : 2026, month - 1, 15, 12));
const row = () => screen.findByRole('button', { name: /^Your 2026/, disabled: false });

beforeEach(() => {
  forgetLoads();
  localStorage.clear();
  getYear.mockReset().mockResolvedValue(year);
  vi.useFakeTimers({ toFake: ['Date'] });
  on(12);
  return () => vi.useRealTimers();
});

test('the row opens the year as one picture, and Share saves it', async () => {
  render(<YearReview token="t" seasonal />);
  fireEvent.click(await row());
  expect(getYear).toHaveBeenCalledWith('t', 2026);
  const card = screen.getByRole('heading', { name: 'My 2026' }).parentElement;
  // Two workouts on 1 June are one day
  expect(screen.getByRole('img', { name: /^5 days trained in 2026, 1 of them/ })).toBeTruthy();
  const says = [
    `${(45000).toLocaleString()} kg lifted`,
    'As heavy as 30 cars',
    'Workouts6',
    'Hours6',
    'Weeks in a row3',
    'Squat131 kg',
    'Most trainedChest',
  ];
  for (const text of says) expect(card.textContent).toContain(text);
  fireEvent.click(screen.getByRole('button', { name: 'Share' }));
  expect(exportCardImage).toHaveBeenCalledWith(card, { name: 'repnetic-2026', share: true });
  await waitFor(() => expect(screen.getByRole('button', { name: 'Share' }).disabled).toBe(false));
  fireEvent.click(screen.getByRole('button', { name: 'Close' }));
  expect(screen.queryByRole('dialog')).toBeNull();
});

test('a member who uses lb sees lb', async () => {
  localStorage.setItem('weight-unit', 'lb');
  render(<YearReview token="t" />);
  fireEvent.click(await row());
  expect(screen.getByText('288 lb')).toBeTruthy();
  expect(screen.getByText((99208).toLocaleString())).toBeTruthy();
});

test('its place is held only once this phone has shown it, so a few workouts never flash a row', async () => {
  let answer;
  const slow = () => getYear.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
  const waiting = () => screen.queryByRole('button', { name: /^Your 2026/, disabled: true });
  slow();
  const first = render(<YearReview token="t" />);
  expect(first.container.innerHTML, 'not known yet').toBe('');
  await act(async () => answer({ ...year, workouts: year.workouts.slice(2) }));
  expect(first.container.innerHTML, 'too few').toBe('');
  first.unmount();
  // Enough now: from the next visit its place is held while it loads
  forgetLoads();
  const enough = render(<YearReview token="t" />);
  await row();
  enough.unmount();
  forgetLoads();
  slow();
  const held = render(<YearReview token="t" />);
  expect(waiting()).toBeTruthy();
  // Workouts deleted since: it goes, and isn't held next time
  await act(async () => answer({ ...year, workouts: [] }));
  expect(held.container.innerHTML).toBe('');
  held.unmount();
  forgetLoads();
  slow();
  expect(render(<YearReview token="t" />).container.innerHTML).toBe('');
});

test('a phone too full to remember the row still shows it', async () => {
  const full = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new DOMException('full', 'QuotaExceededError');
  });
  render(<YearReview token="t" />);
  await row();
  full.mockRestore();
});

test('no row under 5 workouts in the year, or when it cannot load', async () => {
  getYear.mockResolvedValueOnce({ ...year, workouts: year.workouts.slice(2) });
  const few = render(<YearReview token="t" />);
  await waitFor(() => expect(few.container.innerHTML).toBe(''));
  few.unmount();
  forgetLoads();
  getYear.mockRejectedValueOnce(new Error('Not found'));
  const failed = render(<YearReview token="t" />);
  await waitFor(() => expect(failed.container.innerHTML).toBe(''));
});

test('the dashboard shows it in December and January, and January is about the year just ended', async () => {
  on(11);
  const november = render(<YearReview token="t" seasonal />);
  expect(november.container.innerHTML).toBe('');
  expect(getYear).not.toHaveBeenCalled();
  november.unmount();
  on(1);
  render(<YearReview token="t" seasonal />);
  await row();
  expect(getYear).toHaveBeenLastCalledWith('t', 2026);
});
