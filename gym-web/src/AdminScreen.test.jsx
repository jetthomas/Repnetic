import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, expect, test, vi } from 'vitest';
import AdminScreen from './AdminScreen';
import { getStats } from './api';
import { lastDays } from './perDay';

vi.mock('./api', () => ({
  getUsers: vi.fn(() =>
    Promise.resolve([
      {
        id: 1,
        firstName: 'Ana',
        lastName: 'Lima',
        email: 'ana@x.com',
        isAdmin: true,
        active: true,
      },
      // Joined in the last 30 days, then deactivated
      {
        id: 2,
        firstName: 'Bo',
        lastName: 'Ek',
        email: 'bo@x.com',
        active: false,
        createdAt: new Date().toISOString(),
      },
    ]),
  ),
  getStats: vi.fn(),
  // The exercise library section below the users
  getExercises: vi.fn(() => Promise.resolve([])),
}));

// Stats with n logins on the first day of the range asked for
const logins = (n) => (_token, from) =>
  Promise.resolve([
    { day: from, kind: 'login', n },
    { day: from, kind: 'deactivated', n: 1 },
  ]);
const tile = (label) =>
  within(screen.getByText(label, { selector: 'dt' }).parentElement).getByRole('definition');
// The number by the chart's title (BarChart's chart-total), not its axis or bars
const chartTotal = (title) =>
  screen
    .getByText(title, { selector: 'figcaption' })
    .closest('figure')
    .querySelector('.chart-total span').textContent;

beforeEach(() => {
  getStats.mockImplementation(logins(30));
});

test("the tiles count users and the last 30 days' logins", async () => {
  render(<AdminScreen token="t" />);
  expect(await screen.findByText('Bo Ek')).toBeTruthy();
  const month = lastDays(30);
  expect(getStats).toHaveBeenCalledWith('t', month.from, month.to);
  expect(tile('Accounts').textContent).toMatch(/^2\+1/);
  expect(tile('Active').textContent).toMatch(/^1−1/);
  expect(tile('Logins, last 30 days').textContent).toBe('30');
});

test("Activity loads the days picked; a slow answer for the days before can't replace it", async () => {
  let answerMonth;
  getStats.mockImplementation((token, from) => {
    if (from === lastDays(30).from) return new Promise((resolve) => (answerMonth = resolve));
    return logins(7)(token, from);
  });
  render(<AdminScreen token="t" />);
  fireEvent.click(await screen.findByRole('button', { name: 'View activity' }));
  fireEvent.click(screen.getByRole('button', { name: '7 days' }));
  expect(await screen.findByText('Logins per day', { selector: 'figcaption' })).toBeTruthy();
  expect(chartTotal('Logins per day')).toBe('7');
  // The 30 days asked for first answer last
  await act(async () => answerMonth([{ day: lastDays(30).from, kind: 'login', n: 30 }]));
  expect(chartTotal('Logins per day')).toBe('7');
});

test('Activity starts at 30 days again each time it opens', async () => {
  render(<AdminScreen token="t" />);
  fireEvent.click(await screen.findByRole('button', { name: 'View activity' }));
  fireEvent.click(screen.getByRole('button', { name: '90 days' }));
  fireEvent.click(screen.getByRole('button', { name: /Back to Admin/ }));
  fireEvent.click(await screen.findByRole('button', { name: 'View activity' }));
  expect(screen.getByLabelText('From').value).toBe(lastDays(30).from);
});
