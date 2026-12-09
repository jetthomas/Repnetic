import { act, fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, expect, onTestFinished, test, vi } from 'vitest';
import { acceptPrivacy, getProfile, getUsers, login, logout, refresh, verify2fa } from './api';
import App from './App';
import { POLICY_VERSION } from './PrivacyPolicy';

vi.mock('./api', async () => {
  const { POLICY_VERSION } = await import('./PrivacyPolicy');
  const answers = (value) => vi.fn(() => Promise.resolve(value));
  return {
    refresh: vi.fn(),
    login: vi.fn(),
    verify2fa: vi.fn(),
    logout: answers(),
    setOnSessionExpired: vi.fn(),
    verifyEmail: answers(),
    syncBilling: answers(),
    // Has accepted this version of the privacy policy, so the app opens straight away
    getProfile: answers({
      firstName: 'Ana',
      lastName: 'Lima',
      email: 'ana@x.com',
      plus: false,
      privacyAccepted: POLICY_VERSION,
    }),
    acceptPrivacy: answers(),
    getWorkouts: answers([]),
    getWorkoutDays: answers([]),
    getHealth: answers(null),
    getFood: answers([]),
    getMuscles: answers([]),
    getExercises: answers([]),
    getUsers: answers([]),
    getStats: answers([]),
    // Admin's Status card
    timeApi: answers(84),
    getDbHealth: answers({ queryMs: 1, usedMb: 41, maxMb: null }),
    getRoutines: answers([]),
    getWeights: answers([]),
    getWater: vi.fn((_t, date) => Promise.resolve({ date, ml: 0 })),
    getMeasurements: answers([]),
    getRecipes: answers([]),
    createWorkout: answers({}),
  };
});

const tokenFor = (id) => `x.${btoa(JSON.stringify({ sub: id }))}.y`;
const noCookie = Object.assign(new Error('Log in again.'), { status: 401 });
const heading = (name) => screen.findByRole('heading', { level: 1, name });
const tap = (name) => fireEvent.click(screen.getByRole('button', { name }));

beforeEach(() => {
  // mockReset, not just the clear after each test: it also drops a once-answer a test left unused
  refresh.mockReset().mockRejectedValue(noCookie);
  // jsdom keeps history.state between tests, and the app reopens the page it names
  window.history.replaceState(null, '', '/');
});

async function logIn({ stay = true } = {}) {
  render(<App />);
  fireEvent.change(await screen.findByLabelText('Email address'), {
    target: { value: 'ana@x.com' },
  });
  fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'secret' } });
  if (!stay) fireEvent.click(screen.getByLabelText('Stay logged in for 30 days'));
  tap('Log in');
}

test("logging in keeps the API's answer: admin tab, last login, and no stay-logged-in", async () => {
  login.mockResolvedValue({
    accessToken: tokenFor('7'),
    isAdmin: true,
    twoFactor: false,
    lastLogin: '2026-11-28T10:00:00Z',
    failedSince: 2,
  });
  await logIn({ stay: false });
  await heading('Today');
  expect(login).toHaveBeenCalledWith('ana@x.com', 'secret', false, '');
  expect(localStorage.getItem('user-id'), 'not remembered for offline mode').toBeNull();
  tap('Admin');
  await heading('Admin');
  expect(screen.getByText(/2 failed attempts since then/)).toBeTruthy();
});

test('the privacy policy comes first until this version is accepted, then the app opens', async () => {
  getProfile.mockResolvedValueOnce({
    email: 'ana@x.com',
    plus: false,
    privacyAccepted: '2026-01-01',
  });
  refresh.mockResolvedValue({ accessToken: tokenFor('7'), isAdmin: false, twoFactor: false });
  // The policy's end comes on screen as soon as it's watched
  onTestFinished(() => vi.unstubAllGlobals());
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      constructor(seen) {
        this.seen = seen;
      }
      observe() {
        this.seen([{ isIntersecting: true }]);
      }
      disconnect() {}
    },
  );
  render(<App />);
  await heading('Our privacy policy has changed');
  expect(screen.queryByRole('button', { name: /^Account/ })).toBeNull();
  tap('I accept');
  await heading('Today');
  expect(acceptPrivacy).toHaveBeenCalledWith(tokenFor('7'), POLICY_VERSION);
});

test('logging in with a code: 2FA shows as on, and staying logged in remembers who it was', async () => {
  login.mockResolvedValue({ challenge: 'c1', isAdmin: false, twoFactor: false, failedSince: 0 });
  verify2fa.mockResolvedValue({
    accessToken: tokenFor('7'),
    isAdmin: false,
    twoFactor: true,
    failedSince: 0,
  });
  await logIn();
  await heading('Enter your code');
  fireEvent.change(screen.getByLabelText('6-digit code from your authenticator app'), {
    target: { value: '123456' },
  });
  tap('Enter code');
  await heading('Today');
  expect(localStorage.getItem('user-id')).toBe('7');
  expect(screen.queryByRole('button', { name: 'Admin' })).toBeNull();
  fireEvent.click(await screen.findByRole('button', { name: /^Account/ }));
  await heading('Account');
  expect(screen.getByRole('button', { name: 'Turn off' })).toBeTruthy();
});

test("each of Account's pages opens, and its back button returns to Account", async () => {
  refresh.mockResolvedValue({ accessToken: tokenFor('7'), isAdmin: false, twoFactor: false });
  render(<App />);
  await heading('Today');
  for (const [row, title] of [
    [/^Progress/, 'Progress'],
    [/^My exercises/, 'My exercises'],
    [/^Import workouts/, 'Import workouts'],
  ]) {
    fireEvent.click(await screen.findByRole('button', { name: /^Account/ }));
    await heading('Account');
    fireEvent.click(screen.getByRole('button', { name: row }));
    await heading(title);
    tap('Account'); // the page's back button
    await heading('Account');
  }
});

test("Recipes' Back steps back to Calories, as the back gesture would, not adding it again", async () => {
  refresh.mockResolvedValue({ accessToken: tokenFor('7'), isAdmin: false, twoFactor: false });
  render(<App />);
  await heading('Today');
  tap('Calories');
  await heading('Calories');
  // The tab bar opens pages, so its open tab is the current page
  expect(screen.getByRole('button', { name: 'Calories' }).getAttribute('aria-current')).toBe(
    'page',
  );
  fireEvent.click(screen.getByRole('button', { name: /^Recipes/ }));
  await heading('Recipes');
  const entries = window.history.length;
  fireEvent.click(document.querySelector('.back-btn')); // "‹ Calories", named like the tab
  await heading('Calories');
  expect(window.history.length, 'no new entry: the back gesture next leaves Calories').toBe(
    entries,
  );
});

test('Recipes with no page it came from (left in history by an older version): Back opens Calories', async () => {
  window.history.replaceState({ page: 'recipes' }, '');
  refresh.mockResolvedValue({ accessToken: tokenFor('7'), isAdmin: false, twoFactor: false });
  render(<App />);
  await heading('Recipes');
  fireEvent.click(document.querySelector('.back-btn'));
  await heading('Calories');
  expect(window.history.state.page).toBe('calories');
});

test("a hidden tab's page shows the dashboard instead", async () => {
  localStorage.setItem('show-calories', '0');
  refresh.mockResolvedValue({ accessToken: tokenFor('7'), isAdmin: false, twoFactor: false });
  render(<App />);
  await heading('Today');
  // The phone's back button landing on the Calories page
  act(() => window.dispatchEvent(new PopStateEvent('popstate', { state: { page: 'calories' } })));
  await heading('Today');
  expect(screen.queryByRole('button', { name: 'Calories' })).toBeNull();
});

test("the back gesture can't open the Admin page left in history for a member who isn't an admin", async () => {
  refresh.mockResolvedValue({ accessToken: tokenFor('7'), isAdmin: false, twoFactor: false });
  render(<App />);
  await heading('Today');
  // An admin who logged out on this phone left the page in the tab's history
  act(() => window.dispatchEvent(new PopStateEvent('popstate', { state: { page: 'admin' } })));
  await heading('Today');
  expect(getUsers).not.toHaveBeenCalled();
});

test('logging out tells the server and forgets who was signed in on this phone', async () => {
  localStorage.setItem('user-id', '7');
  refresh.mockResolvedValue({ accessToken: tokenFor('7'), isAdmin: false, twoFactor: false });
  render(<App />);
  fireEvent.click(await screen.findByRole('button', { name: /^Account/ }));
  await heading('Account');
  tap('Log out');
  await heading('Log in');
  expect(logout).toHaveBeenCalled();
  expect(localStorage.getItem('user-id')).toBeNull();
  expect(window.history.state, 'a refresh now opens the dashboard, not Account').toBeNull();
});

test('a refresh reopens the page the member was on', async () => {
  window.history.replaceState({ page: 'progress' }, '');
  refresh.mockResolvedValue({ accessToken: tokenFor('7'), isAdmin: false, twoFactor: false });
  render(<App />);
  await heading('Progress');
});

test('turning a tab off in Account hides it, and it stays off next time', async () => {
  refresh.mockResolvedValue({ accessToken: tokenFor('7'), isAdmin: false, twoFactor: false });
  render(<App />);
  fireEvent.click(await screen.findByRole('button', { name: /^Account/ }));
  await heading('Account');
  expect(screen.getByRole('button', { name: 'Calories' })).toBeTruthy();
  fireEvent.click(screen.getByRole('switch', { name: /^Calories tab/ }));
  expect(screen.queryByRole('button', { name: 'Calories' })).toBeNull();
  expect(screen.getByRole('button', { name: 'Workout' })).toBeTruthy();
  expect(localStorage.getItem('show-calories')).toBe('0');
  // Recipes isn't a tab: it opens from the Calories page
  expect(screen.queryByRole('button', { name: 'Recipes' })).toBeNull();
  expect(screen.queryByRole('switch', { name: /^Recipes tab/ })).toBeNull();
});

test('a reset link opens its form, not the dashboard of whoever stayed logged in on this phone', async () => {
  refresh.mockResolvedValueOnce({ accessToken: tokenFor('7'), isAdmin: false, twoFactor: false });
  window.history.replaceState(null, '', '/#reset=abc');
  render(<App />);
  await heading('New password');
  expect(refresh, 'the cookie would sign them in').not.toHaveBeenCalled();
  expect(window.location.hash, 'the token is dropped from the address bar').toBe('');
});

// The Mac (or its tunnel) is down: Cloudflare answers, but with an error, not a sign-in
const serverDown = Object.assign(new Error("BarMetric's server isn't answering."), { status: 530 });
const signedIn = { accessToken: tokenFor('7'), isAdmin: false, twoFactor: false };

test('with the server down, a member who stayed logged in can still log a workout', async () => {
  localStorage.setItem('user-id', '7');
  refresh.mockRejectedValue(serverDown);
  render(<App />);
  expect(await screen.findByRole('button', { name: 'Start workout' })).toBeTruthy();
  expect(screen.queryByRole('heading', { name: 'Log in' })).toBeNull();
});

test("one who didn't stay logged in gets the login form, as with no signal", async () => {
  refresh.mockRejectedValue(serverDown);
  render(<App />);
  await heading('Log in');
});

test('offline mode tries every 30 s to sign in again, and stops once it has', async () => {
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
  try {
    localStorage.setItem('user-id', '7');
    refresh.mockRejectedValueOnce(serverDown).mockResolvedValue(signedIn);
    render(<App />);
    await screen.findByRole('button', { name: 'Start workout' });
    expect(refresh).toHaveBeenCalledTimes(1);
    await act(async () => vi.advanceTimersByTime(30_000));
    expect(refresh, 'back: signed in').toHaveBeenCalledTimes(2);
    await act(async () => vi.advanceTimersByTime(90_000));
    expect(refresh, 'no more tries once signed in').toHaveBeenCalledTimes(2);
  } finally {
    vi.useRealTimers();
  }
});

test('the privacy policy opens at /privacy without logging in', async () => {
  window.history.replaceState(null, '', '/privacy');
  onTestFinished(() => window.history.replaceState(null, '', '/'));
  render(<App />);
  await heading('Privacy policy');
  expect(screen.getByText(/support@barmetric\.app/)).toBeTruthy();
  expect(screen.getByRole('link', { name: /BarMetric/ }).getAttribute('href')).toBe('/');
});

test('while the "Stay logged in" cookie is tried, the logo shows instead of a blank screen', async () => {
  refresh.mockReturnValue(new Promise(() => {}));
  render(<App />);
  expect(screen.getByText('BarMetric')).toBeTruthy();
  expect(screen.queryByLabelText('Email address')).toBeNull();
});
