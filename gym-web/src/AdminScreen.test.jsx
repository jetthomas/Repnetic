import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, expect, test, vi } from 'vitest';
import AdminScreen from './AdminScreen';
import { getStats, getUsers, reactivateUser, sendResetLink } from './api';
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
      // Deactivated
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
  sendResetLink: vi.fn(),
  reactivateUser: vi.fn(),
  // The exercise library section below the users
  getExercises: vi.fn(() => Promise.resolve([])),
}));

// Ana, admin 1, signed in
const token = `x.${btoa(JSON.stringify({ sub: '1' }))}.y`;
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
  render(<AdminScreen token={token} />);
  expect(await screen.findByText('Bo Ek')).toBeTruthy();
  const month = lastDays(30);
  expect(getStats).toHaveBeenCalledWith(token, month.from, month.to);
  // The first time, there's nothing to compare against
  expect(tile('Accounts').textContent).toBe('2');
  expect(tile('Active').textContent).toBe('1');
  expect(tile('Logins, last 30 days').textContent).toBe('30');
});

test('Accounts and Active show what changed since this admin last opened the page, once', async () => {
  // Last time: 1 account, and 2 active (so since then one joined, and one deactivated)
  localStorage.setItem('admin-seen-1', JSON.stringify({ accounts: 1, active: 2 }));
  const { unmount } = render(<AdminScreen token={token} />);
  await screen.findByText('Bo Ek');
  expect(tile('Accounts').textContent).toBe('2+1 (1 more since you last looked)');
  expect(tile('Active').textContent).toBe('1−1 (1 fewer since you last looked)');
  unmount();
  // Opened again (or refreshed) with nothing new: no change shows
  render(<AdminScreen token={token} />);
  await screen.findByText('Bo Ek');
  expect(tile('Accounts').textContent).toBe('2');
  expect(tile('Active').textContent).toBe('1');
});

test("Activity loads the days picked; a slow answer for the days before can't replace it", async () => {
  let answerMonth;
  getStats.mockImplementation((token, from) => {
    if (from === lastDays(30).from) return new Promise((resolve) => (answerMonth = resolve));
    return logins(7)(token, from);
  });
  render(<AdminScreen token={token} />);
  fireEvent.click(await screen.findByRole('button', { name: 'View activity' }));
  fireEvent.click(screen.getByRole('button', { name: '7 days' }));
  expect(await screen.findByText('Logins per day', { selector: 'figcaption' })).toBeTruthy();
  expect(chartTotal('Logins per day')).toBe('7');
  // The 30 days asked for first answer last
  await act(async () => answerMonth([{ day: lastDays(30).from, kind: 'login', n: 30 }]));
  expect(chartTotal('Logins per day')).toBe('7');
});

test('Activity starts at 30 days again each time it opens', async () => {
  render(<AdminScreen token={token} />);
  fireEvent.click(await screen.findByRole('button', { name: 'View activity' }));
  fireEvent.click(screen.getByRole('button', { name: '90 days' }));
  fireEvent.click(screen.getByRole('button', { name: /Back to Admin/ }));
  fireEvent.click(await screen.findByRole('button', { name: 'View activity' }));
  expect(screen.getByLabelText('From').value).toBe(lastDays(30).from);
});

// Says yes in the confirm dialog that a row's button opened
const confirmWith = (label) =>
  act(async () =>
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: label })),
  );

test('a reset link is emailed after a yes and the row says so; a failure says why instead', async () => {
  const users = await getUsers();
  const cy = { id: 3, firstName: 'Cy', lastName: 'Do', email: 'cy@x.com', active: true };
  getUsers.mockResolvedValueOnce([...users, cy]);
  render(<AdminScreen token={token} />);
  const send = async () => {
    fireEvent.click(await screen.findByRole('button', { name: 'Send reset link to Cy Do' }));
    await confirmWith('Send email');
  };

  sendResetLink.mockResolvedValueOnce();
  await send();
  expect(sendResetLink).toHaveBeenCalledWith(token, 3);
  expect(screen.getByText(/Reset link emailed to cy@x.com/)).toBeTruthy();

  sendResetLink.mockRejectedValueOnce(new Error('Too many reset links.'));
  await send();
  expect(screen.getByRole('alert').textContent).toBe('Too many reset links.');
  expect(screen.queryByText(/Reset link emailed/)).toBeNull();
  expect(screen.getByRole('button', { name: 'Send reset link to Cy Do' }).disabled).toBe(false);
});

test('reactivating a member marks their row active; a failure shows on the row', async () => {
  render(<AdminScreen token={token} />);
  const reactivate = async () => {
    fireEvent.click(await screen.findByRole('button', { name: 'Reactivate Bo Ek' }));
    await confirmWith('Reactivate');
  };

  reactivateUser.mockRejectedValueOnce(new Error("Couldn't connect."));
  await reactivate();
  expect(screen.getByRole('alert').textContent).toBe("Couldn't connect.");
  expect(screen.getByText('Deactivated', { selector: '.badge' })).toBeTruthy();

  reactivateUser.mockResolvedValueOnce();
  await reactivate();
  expect(reactivateUser).toHaveBeenLastCalledWith(token, 2);
  expect(screen.queryByText('Deactivated', { selector: '.badge' })).toBeNull();
  expect(screen.queryByRole('alert')).toBeNull();
  expect(screen.getByText('Bo Ek is active again')).toBeTruthy();
});
