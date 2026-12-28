import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, expect, test, vi } from 'vitest';
import AdminScreen from './AdminScreen';
import {
  getDbHealth,
  getStats,
  getUsers,
  reactivateUser,
  sendResetLink,
  setRole,
  timeApi,
} from './api';
import { lastDays } from './perDay';
import { addDays } from './week';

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
  setRole: vi.fn(() => Promise.resolve()),
  // The Exercises tab
  getExercises: vi.fn(() => Promise.resolve([])),
  // Overview's Status card
  timeApi: vi.fn(() => Promise.resolve(84.4)),
  getDbHealth: vi.fn(() => Promise.resolve({ queryMs: 0.4, usedMb: 41, maxMb: 2048 })),
  // Overview's Discount codes card
  getDiscounts: vi.fn(() => Promise.resolve([])),
  getMarketing: vi.fn(() => Promise.resolve({ optedIn: [], optedOut: [] })),
  getAnnouncement: vi.fn(() => Promise.resolve(null)),
  getUpcoming: vi.fn(() => Promise.resolve([])),
}));

// Ana, admin 1, signed in
const token = `x.${btoa(JSON.stringify({ sub: '1' }))}.y`;
const old = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();
// Stats with n logins on the first day of the range asked for
const logins = (n) => (_token, from) =>
  Promise.resolve([
    { day: from, kind: 'login', n },
    { day: from, kind: 'deactivated', n: 1 },
  ]);
// A figure on Overview: its number (the first dd), then the line under it
const figure = (label) =>
  within(screen.getByText(label, { selector: 'dt' }).parentElement).getAllByRole('definition');
// The number by the chart's title (BarChart's chart-total), not its axis or bars
const chartTotal = (title) =>
  screen
    .getByText(title, { selector: 'figcaption' })
    .closest('figure')
    .querySelector('.chart-total span').textContent;
const tab = async (name) => fireEvent.click(await screen.findByRole('button', { name }));

beforeEach(() => {
  getStats.mockImplementation(logins(30));
});

test("the open section is marked pressed, not as the current page: it's part of this one", async () => {
  render(<AdminScreen token={token} />);
  await tab('Members');
  const pressed = (name) => screen.getByRole('button', { name }).getAttribute('aria-pressed');
  expect(pressed('Members')).toBe('true');
  expect(pressed('Overview')).toBe('false');
  expect(document.querySelector('[aria-current]')).toBeNull();
});

test('Members has no heading of its own under its tab, but its section is still named', async () => {
  render(<AdminScreen token={token} />);
  await tab('Members');
  expect(screen.queryByRole('heading', { name: 'Members' })).toBeNull();
  expect(screen.getByRole('region', { name: 'Members' })).toBeTruthy();
});

test('the figures count members, and the last 30 days of workouts against the 30 before', async () => {
  const [span, month] = [lastDays(60), lastDays(30)];
  getStats.mockResolvedValue([
    { day: span.from, kind: 'workout', n: 10 },
    { day: month.from, kind: 'workout', n: 12 },
    { day: month.to, kind: 'login_failed', n: 3 },
  ]);
  render(<AdminScreen token={token} />);
  await waitFor(() => expect(figure('Workouts, last 30 days')[0].textContent).toBe('12'));
  expect(getStats).toHaveBeenCalledWith(token, span.from, span.to);
  expect(figure('Workouts, last 30 days')[1].textContent).toBe('20% more than before');
  expect(figure('Failed logins, last 30 days')[0].textContent).toBe('3');
  // The first time, there's nothing to compare against
  expect(figure('Members')[0].textContent).toBe('2');
  expect(figure('Members')[1].textContent).toBe('1 new this week');
  expect(figure('Active')[0].textContent).toBe('1');
});

test('Members and Active show what changed since this admin last opened the page, once', async () => {
  // Last time: 1 account, and 2 active (so since then one joined, and one deactivated)
  localStorage.setItem('admin-seen-1', JSON.stringify({ accounts: 1, active: 2 }));
  const { unmount } = render(<AdminScreen token={token} />);
  await screen.findByText(/admin without 2FA|admin account has no 2FA/);
  expect(figure('Members')[0].textContent).toBe('2+1 (1 more since you last looked)');
  expect(figure('Active')[0].textContent).toBe('1−1 (1 fewer since you last looked)');
  unmount();
  // Opened again (or refreshed) with nothing new: no change shows
  render(<AdminScreen token={token} />);
  await screen.findByText(/admin without 2FA|admin account has no 2FA/);
  expect(figure('Members')[0].textContent).toBe('2');
  expect(figure('Active')[0].textContent).toBe('1');
});

test('Needs attention lists what to fix, each with its button, or says nothing does', async () => {
  getUsers.mockResolvedValueOnce([
    {
      id: 1,
      firstName: 'Ana',
      lastName: 'Lima',
      email: 'ana@x.com',
      isAdmin: true,
      active: true,
      isYou: true,
    },
    {
      id: 3,
      firstName: 'Cy',
      lastName: 'Do',
      email: 'cy@x.com',
      active: true,
      failedLast7d: 6,
      lastLogin: old,
    },
    { id: 4, firstName: 'Di', lastName: 'Fu', email: 'di@x.com', active: true, createdAt: old },
    {
      id: 5,
      firstName: 'Ed',
      lastName: 'Ng',
      email: 'ed@x.com',
      active: true,
      createdAt: old,
      lastLogin: old,
    },
  ]);
  render(<AdminScreen token={token} />);
  expect(await screen.findByText(/had 6 failed logins this week$/)).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Send reset link to Cy Do' })).toBeTruthy();
  expect(screen.getByText('Your admin account has no 2FA')).toBeTruthy();
  expect(screen.getByText('1 never signed in')).toBeTruthy(); // Di; Ed has signed in

  fireEvent.click(screen.getByRole('button', { name: 'See who never signed in' }));
  const chip = screen.getByRole('button', { name: /^Needs attention/ });
  expect(chip.getAttribute('aria-pressed')).toBe('true');
  expect(screen.getByText('Di Fu')).toBeTruthy();
  expect(screen.queryByText('Ed Ng')).toBeNull();

  cleanup();
  // Opened afresh from the nav bar: a new step in history, on Overview
  window.history.pushState(null, '');
  getUsers.mockResolvedValueOnce([
    { id: 1, firstName: 'Ana', lastName: 'Lima', isAdmin: true, active: true, totpEnabled: true },
  ]);
  render(<AdminScreen token={token} />);
  expect(await screen.findByText('Nothing needs you right now.')).toBeTruthy();
});

test('Members has a column each for logins and workouts, and the chips filter the list', async () => {
  getUsers.mockResolvedValueOnce([
    {
      id: 1,
      firstName: 'Ana',
      lastName: 'Lima',
      isAdmin: true,
      active: true,
      logins: 214,
      workouts: 96,
    },
    { id: 2, firstName: 'Bo', lastName: 'Ek', active: false, logins: 1, workouts: 0 },
  ]);
  render(<AdminScreen token={token} />);
  await tab('Members');
  const row = (await screen.findByText('Ana Lima')).closest('tr');
  const numbers = [...row.querySelectorAll('td.num')].map((td) => td.firstChild.textContent);
  expect(numbers).toEqual(['214', '96']);
  expect(row.textContent).not.toContain('·');

  fireEvent.click(screen.getByRole('button', { name: /^Deactivated/ }));
  expect(screen.queryByText('Ana Lima')).toBeNull();
  expect(screen.getByText('Bo Ek')).toBeTruthy();
});

// The text of one row of the Status card
const statusRow = async (name) =>
  (await screen.findByText(name, { selector: '.row-text' }))
    .closest('li')
    .textContent.replace(name, '');

test('Status says how fast the API and database answered, and the space the data uses', async () => {
  render(<AdminScreen token={token} />);
  expect(await statusRow('API')).toBe('Answered in 84 ms, from this deviceUp');
  expect(await statusRow('Database')).toBe('Answers a query in under 1 ms41 MB used of 2,048 MBUp');
});

test("Status shows the database down with why, and doesn't blame it when the API is down", async () => {
  getDbHealth.mockRejectedValueOnce(new Error('server error'));
  render(<AdminScreen token={token} />);
  expect(await statusRow('Database')).toBe('server errorDown');
  cleanup();

  timeApi.mockRejectedValueOnce(new Error("Couldn't connect."));
  getDbHealth.mockRejectedValueOnce(new Error("Couldn't connect."));
  render(<AdminScreen token={token} />);
  expect(await statusRow('API')).toBe("Couldn't connect.Down");
  expect(await statusRow('Database')).toBe("Can't be checked while the API is downDown");
});

test("Activity loads the days picked; a slow answer for the days before can't replace it", async () => {
  let answerMonth;
  getStats.mockImplementation((token, from) => {
    if (from === lastDays(30).from) return new Promise((resolve) => (answerMonth = resolve));
    return logins(7)(token, from);
  });
  render(<AdminScreen token={token} />);
  await tab('Activity');
  fireEvent.click(screen.getByRole('button', { name: '7 days' }));
  expect(await screen.findByText('Logins per day', { selector: 'figcaption' })).toBeTruthy();
  expect(chartTotal('Logins per day')).toBe('7');
  // The 30 days asked for first answer last
  await act(async () => answerMonth([{ day: lastDays(30).from, kind: 'login', n: 30 }]));
  expect(chartTotal('Logins per day')).toBe('7');
});

test('a typed From after To, or a half-typed year, shows no charts instead of crashing', async () => {
  render(<AdminScreen token={token} />);
  await tab('Activity');
  await screen.findByText('Logins per day', { selector: 'figcaption' });
  const chart = () => screen.queryByText('Logins per day', { selector: 'figcaption' });
  const from = screen.getByLabelText('From');
  fireEvent.change(from, { target: { value: addDays(screen.getByLabelText('To').value, 1) } });
  expect(chart()).toBeNull();
  // Typing 2025 into the year starts at 0002: 740,000 days
  fireEvent.change(from, { target: { value: '0002-01-01' } });
  expect(chart()).toBeNull();
});

test('Activity starts at 30 days again each time it opens', async () => {
  render(<AdminScreen token={token} />);
  await tab('Activity');
  fireEvent.click(screen.getByRole('button', { name: '90 days' }));
  await tab('Overview');
  await tab('Activity');
  expect(screen.getByLabelText('From').value).toBe(lastDays(30).from);
});

// Picks an action from a member's ⋯ menu, then says yes in the confirm dialog it opens
async function fromMenu(name, action, yes) {
  fireEvent.click(await screen.findByRole('button', { name: `More for ${name}` }));
  fireEvent.click(screen.getByRole('button', { name: action }));
  await act(async () =>
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: yes })),
  );
}

test('a reset link is emailed after a yes and the row says so; a failure says why instead', async () => {
  const users = await getUsers();
  const cy = { id: 3, firstName: 'Cy', lastName: 'Do', email: 'cy@x.com', active: true };
  getUsers.mockResolvedValueOnce([...users, cy]);
  render(<AdminScreen token={token} />);
  await tab('Members');

  sendResetLink.mockResolvedValueOnce();
  await fromMenu('Cy Do', 'Send reset link', 'Send email');
  expect(sendResetLink).toHaveBeenCalledWith(token, 3);
  expect(screen.getByText(/Reset link emailed to cy@x.com/)).toBeTruthy();

  sendResetLink.mockRejectedValueOnce(new Error('Too many reset links.'));
  await fromMenu('Cy Do', 'Send reset link', 'Send email');
  expect(screen.getByRole('alert').textContent).toBe('Too many reset links.');
  expect(screen.queryByText(/Reset link emailed/)).toBeNull();
  // An admin's menu has no reset link: the API refuses them, as the link turns 2FA off
  fireEvent.click(screen.getByRole('button', { name: 'More for Ana Lima' }));
  expect(screen.queryByRole('button', { name: 'Send reset link' })).toBeNull();
});

test('reactivating a member marks their row active; a failure shows on the row', async () => {
  render(<AdminScreen token={token} />);
  await tab('Members');

  reactivateUser.mockRejectedValueOnce(new Error("Couldn't connect."));
  await fromMenu('Bo Ek', 'Reactivate', 'Reactivate');
  expect(screen.getByRole('alert').textContent).toBe("Couldn't connect.");
  expect(screen.getByText('Deactivated', { selector: '.badge' })).toBeTruthy();

  reactivateUser.mockResolvedValueOnce();
  await fromMenu('Bo Ek', 'Reactivate', 'Reactivate');
  expect(reactivateUser).toHaveBeenLastCalledWith(token, 2);
  expect(screen.queryByText('Deactivated', { selector: '.badge' })).toBeNull();
  expect(screen.queryByRole('alert')).toBeNull();
  expect(screen.getByText('Bo Ek is active again')).toBeTruthy();
});

test('a member is made a PT after a yes; their menu then offers the other two roles, in red', async () => {
  const users = await getUsers();
  const cy = { id: 3, firstName: 'Cy', lastName: 'Do', email: 'cy@x.com', active: true };
  getUsers.mockResolvedValueOnce([...users, cy]);
  render(<AdminScreen token={token} />);
  await tab('Members');
  const badge = () =>
    within(screen.getByText('cy@x.com').closest('tr')).getByText(/./, { selector: '.badge' });
  expect(badge().textContent).toBe('Member');

  await fromMenu('Cy Do', 'Make PT', 'Make PT');
  expect(setRole).toHaveBeenCalledWith(token, 3, 'pt');
  expect(badge().textContent).toBe('PT');
  expect(screen.getByText('Cy Do is now a PT')).toBeTruthy();

  // Losing PT takes their clients away, so both choices are red
  fireEvent.click(screen.getByRole('button', { name: 'More for Cy Do' }));
  expect(screen.queryByRole('button', { name: 'Make PT' })).toBeNull();
  for (const role of ['Make admin', 'Make member'])
    expect(screen.getByRole('button', { name: role }).className).toContain('danger');
  fireEvent.click(screen.getByRole('button', { name: 'Make member' }));
  expect(
    within(screen.getByRole('dialog')).getByText(/Their clients lose them as their PT/),
  ).toBeTruthy();
});

test('cancelling a role change leaves the role as it was', async () => {
  const users = await getUsers();
  getUsers.mockResolvedValueOnce([
    ...users,
    { id: 3, firstName: 'Cy', lastName: 'Do', email: 'cy@x.com', active: true },
  ]);
  render(<AdminScreen token={token} />);
  await tab('Members');
  fireEvent.click(await screen.findByRole('button', { name: 'More for Cy Do' }));
  fireEvent.click(screen.getByRole('button', { name: 'Make admin' }));
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel' }));
  expect(setRole).not.toHaveBeenCalled();
  expect(within(screen.getByText('cy@x.com').closest('tr')).getByText('Member')).toBeTruthy();
});

test("on a phone the Overview's parts fold, each saying the main thing on its title row", async () => {
  window.matchMedia = () => ({
    matches: true,
    addEventListener() {},
    removeEventListener() {},
  });
  render(<AdminScreen token={token} />);
  expect(await screen.findByText(/^\d+ to sort out$/)).toBeTruthy();
  expect(screen.getByText('2 members')).toBeTruthy();
  const titles = [...document.querySelectorAll('details summary h2')].map((h) => h.textContent);
  expect(titles.slice(0, 2)).toEqual(['Needs attention', 'Figures']);
  delete window.matchMedia;
  localStorage.clear();
});

test('Back from any tab returns to Overview, not tab by tab, then leaves Admin', async () => {
  render(<AdminScreen token={token} />);
  const pressed = (name) => screen.getByRole('button', { name }).getAttribute('aria-pressed');
  await tab('Members');
  await tab('Activity');
  act(() => window.history.back());
  await waitFor(() => expect(pressed('Overview')).toBe('true'));
  expect(window.history.state?.views?.admin).toBeUndefined();
});
