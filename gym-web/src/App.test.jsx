import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { StrictMode } from 'react';
import { beforeEach, expect, onTestFinished, test, vi } from 'vitest';
import {
  acceptPrivacy,
  addFood,
  answerCoach,
  confirmEmail,
  deleteChat,
  getMyCoach,
  getClients,
  getProfile,
  getPushKey,
  getUnread,
  getUsers,
  getWorkout,
  getWorkouts,
  login,
  logout,
  putBirthDate,
  refresh,
  resetPassword,
  savePush,
  seeAnnouncement,
  setOnSessionExpired,
  socialLogin,
  updateWorkout,
  verify2fa,
} from './api';
import App from './App';
import CrashScreen from './CrashScreen';
import { POLICY_VERSION } from './policyVersion';

vi.mock('./socialSignIn', () => ({
  socialProviders: ['google'],
  providerName: () => 'Google',
  signInWith: vi.fn(() => Promise.resolve({ provider: 'google', idToken: 'id' })),
}));
vi.mock('./api', async () => {
  const { POLICY_VERSION } = await import('./policyVersion');
  const answers = (value) => vi.fn(() => Promise.resolve(value));
  return {
    refresh: vi.fn(),
    eraseAccount: answers(),
    login: vi.fn(),
    socialLogin: vi.fn(),
    verify2fa: vi.fn(),
    logout: answers(),
    setOnSessionExpired: vi.fn(),
    verifyEmail: answers(),
    resetPassword: answers(),
    confirmEmail: answers(),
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
    putBirthDate: answers(),
    getWorkouts: answers([]),
    getWorkout: vi.fn(),
    updateWorkout: vi.fn(),
    getWorkoutDays: answers([]),
    getHealth: answers(null),
    getFood: answers([]),
    getMuscles: answers([]),
    getInsights: answers({ weeks: Array(16).fill({ foodDays: 0, workouts: 0 }), lifts: null }),
    getRecords: answers([]),
    getYear: answers({ workouts: [] }),
    getExercises: answers([]),
    getUsers: answers([]),
    getStats: answers([]),
    getPlusPrice: answers(null),
    // Admin's Status card
    timeApi: answers(84),
    serverReady: answers('ok'),
    getDbHealth: answers({ queryMs: 1, usedMb: 41, maxMb: null }),
    getDiscounts: answers([]),
    getMarketing: answers({ optedIn: [], optedOut: [] }),
    // What's new
    getAnnouncement: answers(null),
    getUpcoming: answers([]),
    seeAnnouncement: answers(),
    getRoutines: answers([]),
    getWeights: answers([]),
    getGoalWeight: answers({ kg: null }),
    getReminders: answers({ train: null, weigh: null }),
    getWater: vi.fn((_t, date) => Promise.resolve({ date, ml: 0 })),
    getMeasurements: answers([]),
    getRecipes: answers([]),
    createWorkout: answers({}),
    addFood: answers(),
    getRecentFood: answers([]),
    getSavedMeals: answers([]),
    // PT coaching
    getClients: answers([]),
    getMyCoach: answers({ invites: [], active: null }),
    answerCoach: answers(),
    getUnread: answers([]),
    // The first answer, then a wait nothing ends
    waitForNews: vi.fn((_token, seen) =>
      seen ? new Promise(() => {}) : Promise.resolve({ seen: 1 }),
    ),
    deleteChat: answers(),
    getMessages: answers({ messages: [], more: false, ended: false }),
    getPushKey: vi.fn(),
    savePush: answers(),
  };
});

const tokenFor = (id) => `x.${btoa(JSON.stringify({ sub: id }))}.y`;
const noCookie = Object.assign(new Error('Log in again.'), { status: 401 });
const heading = (name) => screen.findByRole('heading', { level: 1, name });
const tap = (name) => fireEvent.click(screen.getByRole('button', { name }));
const type = (name, value) => fireEvent.change(screen.getByLabelText(name), { target: { value } });

beforeEach(() => {
  // Every fake back to its answer in vi.mock above, not just the clear after each test: a once-answer
  // left by a test that failed would go to the next one, and fail that too
  vi.resetAllMocks();
  refresh.mockRejectedValue(noCookie);
  // The plan and name one test saved on the phone would otherwise show in the next
  localStorage.removeItem('profile-saved');
  // Their first-day set-up is done, so an empty account opens on the dashboard
  for (const id of ['7', '8']) localStorage.setItem(`first-day-${id}`, '1');
  // Back to the first address too: vitest.setup.js clears history's state, not the address
  window.history.replaceState(null, '', '/');
});

async function logIn({ stay = true } = {}) {
  render(<App />);
  // On the website a signed-out visitor starts on the Welcome page
  fireEvent.click(await screen.findByRole('button', { name: 'Log in' }));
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
  await heading('Dashboard');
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
  // Found, not just got: it says "Scroll to the end to accept" until the render after the end is seen
  fireEvent.click(await screen.findByRole('button', { name: 'I accept' }));
  await heading('Dashboard');
  expect(acceptPrivacy).toHaveBeenCalledWith(tokenFor('7'), POLICY_VERSION);
});

test('the logo stays till the profile says what opens first, except for a member this phone knows', async () => {
  refresh.mockResolvedValue({ accessToken: tokenFor('7'), isAdmin: false, twoFactor: false });
  const opening = () => document.querySelector('.admin-page.opening');
  let answer;
  getProfile.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
  render(<App />);
  await waitFor(() => expect(opening()).toBeTruthy());
  await act(async () =>
    answer({ email: 'ana@x.com', privacyAccepted: POLICY_VERSION, ageChecked: false }),
  );
  await heading('One more thing');
  cleanup();

  // Never answered, so the next visit waits again; with no answer at all the app opens
  let fail;
  getProfile.mockReturnValueOnce(new Promise((_, reject) => (fail = reject)));
  render(<App />);
  await waitFor(() => expect(opening()).toBeTruthy());
  await act(async () => fail(new Error('No signal.')));
  expect(opening()).toBeNull();
  cleanup();

  render(<App />);
  await waitFor(() =>
    expect(JSON.parse(localStorage.getItem('profile-saved')).policy).toBe(POLICY_VERSION),
  );
  cleanup();
  getProfile.mockReturnValueOnce(new Promise(() => {}));
  render(<App />);
  await heading('Dashboard');
  expect(opening()).toBeNull();
});

test('a member who never gave a date of birth is asked once, and under 16 stays out', async () => {
  getProfile.mockResolvedValueOnce({
    firstName: 'Ana',
    email: 'ana@x.com',
    plus: false,
    privacyAccepted: POLICY_VERSION,
    ageChecked: false,
  });
  refresh.mockResolvedValue({ accessToken: tokenFor('7'), isAdmin: false, twoFactor: false });
  render(<App />);
  await heading('One more thing');
  expect(screen.getByText('Hi Ana. When were you born?')).toBeTruthy();
  type('Day', '17');
  type('Month', '5');
  type('Year', String(new Date().getFullYear() - 10));
  expect(screen.getByText('You need to be 16 or over to use Repnetic.')).toBeTruthy();
  tap('Continue');
  expect(putBirthDate).not.toHaveBeenCalled();
  type('Year', '1990');
  tap('Continue');
  await heading('Dashboard');
  expect(putBirthDate).toHaveBeenCalledWith(tokenFor('7'), '1990-05-17');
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
  await heading('Dashboard');
  expect(localStorage.getItem('user-id')).toBe('7');
  expect(screen.queryByRole('button', { name: 'Admin' })).toBeNull();
  fireEvent.click(await screen.findByRole('button', { name: /^Account/ }));
  await heading('Account');
  expect(screen.getByRole('button', { name: 'Turn off' })).toBeTruthy();
});

test("each of Account's pages opens, and its back button returns to Account", async () => {
  refresh.mockResolvedValue({ accessToken: tokenFor('7'), isAdmin: false, twoFactor: false });
  render(<App />);
  await heading('Dashboard');
  for (const [row, title] of [
    [/^Progress/, 'Progress'],
    [/^My exercises/, 'My exercises'],
    [/^Import workouts/, 'Import workouts'],
  ]) {
    fireEvent.click(await screen.findByRole('button', { name: /^Account/ }));
    await heading('Account');
    fireEvent.click(screen.getByRole('button', { name: row }));
    await heading(title);
    tap('Back to Account');
    await heading('Account');
  }
});

test("Recipes' Back steps back to Calories, as the back gesture would, not adding it again", async () => {
  localStorage.setItem('show-recipes', '1');
  refresh.mockResolvedValue({ accessToken: tokenFor('7'), isAdmin: false, twoFactor: false });
  render(<App />);
  await heading('Dashboard');
  tap('Calories');
  await heading('Calories');
  // The tab bar opens pages, so its open tab is the current page
  expect(screen.getByRole('button', { name: 'Calories' }).getAttribute('aria-current')).toBe(
    'page',
  );
  fireEvent.click(screen.getByRole('button', { name: /^Recipes/ }));
  await heading('Recipes');
  const entries = window.history.length;
  fireEvent.click(document.querySelector('.back-btn'));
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
  await heading('Dashboard');
  // The phone's back button landing on the Calories page
  act(() => window.dispatchEvent(new PopStateEvent('popstate', { state: { page: 'calories' } })));
  await heading('Dashboard');
  expect(screen.queryByRole('button', { name: 'Calories' })).toBeNull();
});

test("the back gesture can't open the Admin page left in history for a member who isn't an admin", async () => {
  refresh.mockResolvedValue({ accessToken: tokenFor('7'), isAdmin: false, twoFactor: false });
  render(<App />);
  await heading('Dashboard');
  // An admin who logged out on this phone left the page in the tab's history
  act(() => window.dispatchEvent(new PopStateEvent('popstate', { state: { page: 'admin' } })));
  await heading('Dashboard');
  expect(getUsers).not.toHaveBeenCalled();
});

test('logging out tells the server and forgets who was signed in on this phone', async () => {
  localStorage.setItem('user-id', '7');
  refresh.mockResolvedValue({ accessToken: tokenFor('7'), isAdmin: false, twoFactor: false });
  render(<App />);
  fireEvent.click(await screen.findByRole('button', { name: /^Account/ }));
  await heading('Account');
  await waitFor(() =>
    expect(JSON.parse(localStorage.getItem('profile-saved'))?.firstName, 'kept for next time').toBe(
      'Ana',
    ),
  );
  tap('Log out');
  await heading('Log in');
  expect(logout).toHaveBeenCalled();
  expect(localStorage.getItem('user-id')).toBeNull();
  expect(localStorage.getItem('profile-saved'), 'nor their name and plan').toBeNull();
  expect(window.history.state, 'a refresh now opens Log in, not Account').toEqual({
    page: 'login',
  });
});

test("logging out takes the member's foods and exercise list off this phone, but not waiting uploads", async () => {
  localStorage.setItem('user-id', '7');
  // Kept for offline mode, which needs "Stay logged in": once logged out, nothing reads them
  localStorage.setItem('recent-food-7', '[{"name":"Toast"}]');
  localStorage.setItem('recent-food-breakfast-7', '[{"name":"Toast"}]');
  localStorage.setItem('saved-meals-7', '[{"name":"Usual"}]');
  localStorage.setItem('exercises-7', '[{"name":"My press"}]');
  localStorage.setItem('outbox', '[{"userId":"7","food":{"name":"Toast"}}]');
  refresh.mockResolvedValue({ accessToken: tokenFor('7'), isAdmin: false, twoFactor: false });
  render(<App />);
  fireEvent.click(await screen.findByRole('button', { name: /^Account/ }));
  await heading('Account');
  tap('Log out');
  await heading('Log in');
  for (const key of ['recent-food-7', 'recent-food-breakfast-7', 'saved-meals-7', 'exercises-7'])
    expect(localStorage.getItem(key), key).toBeNull();
  expect(localStorage.getItem('outbox'), 'they upload at the next login').not.toBeNull();
});

test('deleting the account takes their exercise and food copies off this phone, as a log out does', async () => {
  localStorage.setItem('user-id', '7');
  refresh.mockResolvedValue({ accessToken: tokenFor('7'), isAdmin: false, twoFactor: false });
  render(<App />);
  localStorage.setItem('recent-food-7', '[{"name":"Toast"}]');
  localStorage.setItem('saved-meals-7', '[{"name":"Usual"}]');
  localStorage.setItem('exercises-7', '[{"name":"My press"}]');
  fireEvent.click(await screen.findByRole('button', { name: /^Account/ }));
  await heading('Account');
  tap('Delete');
  fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'secret' } });
  tap('Delete account forever');
  await heading('Log in');
  for (const key of ['recent-food-7', 'saved-meals-7', 'exercises-7'])
    expect(localStorage.getItem(key), key).toBeNull();
});

test("a session that runs out takes the member's foods off this phone too, without Stay logged in", async () => {
  refresh.mockRejectedValue(noCookie);
  login.mockResolvedValue({ accessToken: tokenFor('7'), isAdmin: false, twoFactor: false });
  await logIn({ stay: false });
  await heading('Dashboard');
  localStorage.setItem('recent-food-7', '[{"name":"Toast"}]');
  // The 1-hour token ran out and there's no cookie to renew it
  await act(() => setOnSessionExpired.mock.calls.at(-1)[0](tokenFor('7')));
  await heading('Log in');
  expect(localStorage.getItem('recent-food-7')).toBeNull();
});

test('a renewed token checks the profile without downloading the photo again, which stays', async () => {
  localStorage.setItem('user-id', '7');
  const renewed = `x.${btoa(JSON.stringify({ sub: '7', n: 2 }))}.z`;
  refresh
    .mockResolvedValueOnce({ accessToken: tokenFor('7'), isAdmin: false, twoFactor: false })
    .mockResolvedValue({ accessToken: renewed, isAdmin: false, twoFactor: false });
  getProfile.mockResolvedValueOnce({
    email: 'ana@x.com',
    plus: false,
    privacyAccepted: POLICY_VERSION,
    avatar: '/9j/photo',
  });
  const { container } = render(<App />);
  await heading('Dashboard');
  expect(getProfile).toHaveBeenLastCalledWith(tokenFor('7'), true);
  await waitFor(() => expect(container.querySelector('img[src$="/9j/photo"]')).toBeTruthy());
  getProfile.mockResolvedValueOnce({
    email: 'ana@x.com',
    plus: true,
    privacyAccepted: POLICY_VERSION,
    avatar: null,
  });
  // The hour is up: api.js asks App for a new token
  let answered;
  await act(async () => {
    answered = await setOnSessionExpired.mock.calls.at(-1)[0](tokenFor('7'));
  });
  expect(answered, 'the request is sent again with it').toBe(renewed);
  await waitFor(() => expect(getProfile).toHaveBeenLastCalledWith(renewed, false));
  await act(() => getProfile.mock.results.at(-1).value);
  expect(container.querySelector('img[src$="/9j/photo"]'), 'the photo stays').toBeTruthy();
});

test('logging out with an hour-old token still signs out, here and on the server', async () => {
  localStorage.setItem('user-id', '7');
  refresh
    .mockResolvedValueOnce({ accessToken: tokenFor('7'), isAdmin: false, twoFactor: false })
    .mockResolvedValue({ accessToken: 'fresh', isAdmin: false, twoFactor: false });
  render(<App />);
  fireEvent.click(await screen.findByRole('button', { name: /^Account/ }));
  await heading('Account');
  // The API answers 401, and api.js asks App for a new token, as it does for any request
  const expired = setOnSessionExpired.mock.calls.at(-1)[0];
  logout.mockImplementationOnce(() => {
    expired(tokenFor('7'));
    return Promise.reject(noCookie);
  });
  tap('Log out');
  await heading('Log in');
  await waitFor(() => expect(logout).toHaveBeenLastCalledWith('fresh'));
  expect(screen.getByRole('heading', { level: 1, name: 'Log in' })).toBeTruthy();
});

// Logs out with no signal, so the server never hears it and the cookie would still sign them in
async function logOutOffline() {
  refresh.mockResolvedValue(signedIn);
  const { unmount } = render(<App />);
  fireEvent.click(await screen.findByRole('button', { name: /^Account/ }));
  await heading('Account');
  logout.mockRejectedValueOnce(new Error("Couldn't connect."));
  tap('Log out');
  await heading('Log in');
  await act(async () => {});
  logout.mockClear();
  return unmount;
}

test('logging out with no signal stays logged out: the next visit ends the session, not reopens it', async () => {
  const close = await logOutOffline();
  close();
  render(<App />);
  await heading('Log in');
  expect(logout, 'now the server hears it').toHaveBeenCalledWith(signedIn.accessToken);
  expect(screen.queryByRole('heading', { level: 1, name: 'Dashboard' })).toBeNull();
  // Done: the visit after that is an ordinary one
  cleanup();
  logout.mockClear();
  render(<App />);
  await heading('Dashboard');
  expect(logout).not.toHaveBeenCalled();
});

test('a log out still owed is kept while the server is out of reach, and sent once online', async () => {
  const close = await logOutOffline();
  close();
  refresh.mockRejectedValueOnce(new Error("Couldn't connect."));
  render(<App />);
  await heading('Log in');
  expect(logout).not.toHaveBeenCalled();
  await act(async () => window.dispatchEvent(new Event('online')));
  expect(logout).toHaveBeenCalledWith(signedIn.accessToken);
  expect(screen.getByRole('heading', { level: 1, name: 'Log in' })).toBeTruthy();
});

test('a log out still owed never ends the session of whoever logs in next', async () => {
  const close = await logOutOffline();
  close();
  refresh.mockRejectedValueOnce(new Error("Couldn't connect."));
  login.mockResolvedValue(signedIn);
  render(<App />);
  await heading('Log in');
  fireEvent.change(screen.getByLabelText('Email address'), { target: { value: 'ana@x.com' } });
  fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'secret' } });
  tap('Log in');
  await heading('Dashboard');
  await act(async () => window.dispatchEvent(new Event('online')));
  expect(logout).not.toHaveBeenCalled();
});

test("a cookie that's now another member's never renews this one's session", async () => {
  localStorage.setItem('user-id', '7');
  refresh
    .mockResolvedValueOnce({ accessToken: tokenFor('7'), isAdmin: false, twoFactor: false })
    .mockResolvedValue({ accessToken: tokenFor('8'), isAdmin: false, twoFactor: false });
  render(<App />);
  await heading('Dashboard');
  let answered;
  await act(async () => {
    answered = await setOnSessionExpired.mock.calls.at(-1)[0](tokenFor('7'));
  });
  expect(answered, "or 7's workout would be saved as 8's").toBeNull();
  await heading('Log in');
});

test('a refresh reopens the page the member was on, and the browser tab names each page', async () => {
  window.history.replaceState({ page: 'progress' }, '');
  refresh.mockResolvedValue({ accessToken: tokenFor('7'), isAdmin: false, twoFactor: false });
  render(<App />);
  await heading('Progress');
  expect(document.title).toBe('Progress | Repnetic');
  fireEvent.click(await screen.findByRole('button', { name: /^Account/ }));
  await heading('Account');
  expect(document.title).toBe('Account | Repnetic');
  tap('Log out');
  await heading('Log in');
  expect(document.title).toBe('Log in | Repnetic');
});

// With the app closed, a tapped notification opens it at an address of its own (public/sw.js)
test.each([
  ['/?remind=weigh', 'Account'],
  ['/?remind=train', 'Workout'],
])('opened from a reminder (%s), a refresh stays where the member is', async (address, name) => {
  refresh.mockResolvedValue({ accessToken: tokenFor('7'), isAdmin: false, twoFactor: false });
  window.history.replaceState(null, '', address);
  const opened = render(<App />);
  await heading(name);
  if (name === 'Account')
    expect(await screen.findByRole('dialog', { name: 'Weight' })).toBeTruthy();
  expect(window.location.search).toBe('');
  opened.unmount();
  const again = render(<App />);
  await heading(name);
  expect(screen.queryByRole('dialog'), 'opened once, not at each refresh').toBeNull();
  fireEvent.click(screen.getByRole('button', { name: /^Calories/ }));
  await heading('Calories');
  again.unmount();
  render(<App />);
  await heading('Calories');
});

test('Progress goes back to where it was opened: the dashboard or Account', async () => {
  refresh.mockResolvedValue({ accessToken: tokenFor('7'), isAdmin: false, twoFactor: false });
  const recent = { id: 1, name: 'Push day', date: new Date().toISOString(), sets: 3 };
  getWorkouts.mockResolvedValue([recent]);
  onTestFinished(() => getWorkouts.mockResolvedValue([]));
  render(<App />);
  fireEvent.click(await screen.findByRole('button', { name: 'See progress' }));
  await heading('Progress');
  tap('Back to Dashboard');
  await heading('Dashboard');
  fireEvent.click(screen.getByRole('button', { name: /^Account/ }));
  await heading('Account');
  fireEvent.click(screen.getByRole('button', { name: /^Progress/ }));
  await heading('Progress');
  tap('Back to Account');
  await heading('Account');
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

test('a new email link changes the email, then asks for a log in so the new address loads', async () => {
  const mine = tokenFor('7');
  refresh.mockResolvedValueOnce({ accessToken: mine, isAdmin: false, twoFactor: false });
  window.history.replaceState(null, '', '/#email=abc');
  render(<App />);
  expect(await screen.findByText('Email changed. Log in to continue.')).toBeTruthy();
  expect(confirmEmail, 'as whoever stayed logged in here').toHaveBeenCalledWith(mine, 'abc');
  expect(getProfile, 'the app would load the old address').not.toHaveBeenCalled();
  expect(window.location.hash, 'the token is dropped from the address bar').toBe('');
});

test('a new email link opened where nobody is logged in waits for the log in', async () => {
  refresh.mockRejectedValueOnce(Object.assign(new Error('Not signed in'), { status: 401 }));
  window.history.replaceState(null, '', '/#email=waits');
  render(<App />);
  expect(await screen.findByText('Log in with your old email to finish changing it.')).toBeTruthy();
  expect(confirmEmail, 'whoever got the email by mistake can do nothing').not.toHaveBeenCalled();

  const mine = tokenFor('7');
  login.mockResolvedValueOnce({ accessToken: mine, isAdmin: false, twoFactor: false });
  type('Email address', 'ana@x.com');
  type('Password', 'hunter22');
  fireEvent.click(screen.getByRole('button', { name: 'Log in' }));
  expect(await screen.findByText('Email changed. Log in to continue.')).toBeTruthy();
  expect(confirmEmail).toHaveBeenCalledWith(mine, 'waits');
  expect(screen.getByLabelText('Password').value, 'a fresh form').toBe('');

  // The next log in is an ordinary one
  login.mockResolvedValueOnce({ accessToken: mine, isAdmin: false, twoFactor: false });
  type('Email address', 'new@x.com');
  type('Password', 'hunter22');
  fireEvent.click(screen.getByRole('button', { name: 'Log in' }));
  await heading('Dashboard');
  expect(confirmEmail).toHaveBeenCalledTimes(1);
});

test('StrictMode opening the email link twice sends it once: a link works only once', async () => {
  confirmEmail
    .mockResolvedValueOnce()
    .mockRejectedValueOnce(new Error('This link is invalid or has expired.'));
  refresh.mockResolvedValue({ accessToken: tokenFor('7'), isAdmin: false, twoFactor: false });
  window.history.replaceState(null, '', '/#email=twice');
  render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
  expect(await screen.findByText('Email changed. Log in to continue.')).toBeTruthy();
  expect(confirmEmail).toHaveBeenCalledTimes(1);
});

// The API (or its tunnel) is down: Cloudflare answers, but with an error, not a sign-in
const serverDown = Object.assign(new Error("Repnetic's server isn't answering."), { status: 530 });
const signedIn = { accessToken: tokenFor('7'), isAdmin: false, twoFactor: false };

test('with the server down, a member who stayed logged in can still log a workout', async () => {
  localStorage.setItem('user-id', '7');
  refresh.mockRejectedValue(serverDown);
  render(<App />);
  expect(await screen.findByRole('button', { name: 'Start workout' })).toBeTruthy();
  expect(screen.queryByRole('heading', { name: 'Log in' })).toBeNull();
  expect(screen.queryByRole('heading', { name: 'Routines' }), "routines can't load").toBeNull();
});

test("on the website one who didn't stay logged in gets the Welcome page, as with no signal", async () => {
  refresh.mockRejectedValue(serverDown);
  render(<App />);
  await heading('Log your lifts and your food in one app.');
});

test('Sign up on the Welcome page opens Create account, and Back returns to it', async () => {
  render(<App />);
  await heading('Log your lifts and your food in one app.');
  tap('Sign up');
  await heading('Create account');
  act(() => window.history.back());
  await heading('Log your lifts and your food in one app.');
});

test('signing up with Google opens the dashboard, with its tab lit', async () => {
  socialLogin.mockResolvedValue(signedIn);
  render(<App />);
  await heading('Log your lifts and your food in one app.');
  tap('Sign up');
  await heading('Create account');
  tap('Continue with Google');
  await heading('Dashboard');
  expect(screen.getByRole('button', { name: 'Dashboard' }).getAttribute('aria-current')).toBe(
    'page',
  );
  expect(localStorage.getItem('user-id'), 'stays logged in').toBe('7');
});

test('leaving Create account (signed up, or Back to login) after Welcome: a refresh opens Log in', async () => {
  render(<App />);
  await heading('Log your lifts and your food in one app.');
  tap('Sign up');
  await heading('Create account');
  tap('Back to login');
  await heading('Log in');
  expect(window.history.state.page).toBe('login');
});

test("an email link's notice shows on the login form, not the Welcome page", async () => {
  window.history.replaceState(null, '', '/#verify=abc');
  render(<App />);
  await heading('Log in');
  expect(await screen.findByText('Email confirmed. Log in here or in the app.')).toBeTruthy();
  expect(screen.queryByRole('link', { name: 'Open the app' }), 'not on a computer').toBeNull();
});

test('on a phone, an email link offers the way back to the app, and a plain visit does not', async () => {
  const phone = vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue('Mozilla/5.0 (iPhone)');
  try {
    window.history.replaceState({ page: 'login' }, '', '/');
    const plain = render(<App />);
    await heading('Log in');
    expect(screen.queryByRole('link', { name: 'Open the app' })).toBeNull();
    plain.unmount();
    window.history.replaceState(null, '', '/#verify=abc');
    render(<App />);
    const link = await screen.findByRole('link', { name: 'Open the app' });
    expect(link.getAttribute('href')).toBe('repnetic://open');
  } finally {
    phone.mockRestore();
  }
});

test('offline mode tries every 30 s to sign in again, and stops once it has', async () => {
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
  try {
    localStorage.setItem('user-id', '7');
    refresh.mockRejectedValueOnce(serverDown).mockResolvedValue(signedIn);
    render(<App />);
    await screen.findByRole('button', { name: 'Start workout' });
    expect(refresh).toHaveBeenCalledTimes(1);
    await act(async () => {}); // the 30 s timer starts just after the page shows
    await act(async () => vi.advanceTimersByTime(30_000));
    expect(refresh, 'back: signed in').toHaveBeenCalledTimes(2);
    await act(async () => vi.advanceTimersByTime(90_000));
    expect(refresh, 'no more tries once signed in').toHaveBeenCalledTimes(2);
  } finally {
    vi.useRealTimers();
  }
});

test("offline because the server is down, it says that, and 'No signal' once there is none", async () => {
  vi.useFakeTimers();
  onTestFinished(() => vi.useRealTimers());
  localStorage.setItem('user-id', '7');
  refresh.mockRejectedValue(Object.assign(new Error('down'), { status: 503 }));
  await act(async () => render(<App />));
  const note = () => document.querySelector('.offline-note').textContent;
  expect(note()).toBe('Our server is down right now. Trying again in 30 s');
  refresh.mockRejectedValue(new Error("Couldn't connect."));
  await act(async () => vi.advanceTimersByTime(30_000));
  expect(note()).toBe('No signal. Trying again in 30 s');
});

test('offline, the Calories tab logs food on the phone, and once signed in it uploads and the whole page opens', async () => {
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
  try {
    localStorage.setItem('user-id', '7');
    refresh.mockRejectedValueOnce(serverDown).mockResolvedValue(signedIn);
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: 'Calories' }));
    const lunch = screen.getByRole('region', { name: 'Lunch' });
    fireEvent.click(within(lunch).getByRole('button', { name: 'Add food to Lunch' }));
    fireEvent.change(screen.getByLabelText('Food'), { target: { value: 'Oats' } });
    fireEvent.change(screen.getByLabelText('Calories'), { target: { value: '300' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    expect(await within(lunch).findByText('Oats')).toBeTruthy();
    expect(addFood).not.toHaveBeenCalled();

    await act(async () => vi.advanceTimersByTime(30_000));
    await waitFor(() =>
      expect(addFood).toHaveBeenCalledWith(
        signedIn.accessToken,
        expect.objectContaining({ meal: 'lunch', name: 'Oats', kcal: 300 }),
      ),
    );
    // No target saved yet (getHealth answers null), so Calories opens on setting one
    await heading('Calories');
    expect(JSON.parse(localStorage.getItem('outbox'))).toEqual([]);
  } finally {
    vi.useRealTimers();
  }
});

// Member 7's workout, half done on this phone
const saveDraft7 = () =>
  localStorage.setItem(
    'workout-draft-7',
    JSON.stringify({
      clientId: 'c1',
      name: 'Push day',
      notes: '',
      startedAt: Date.now(),
      unit: 'kg',
      exercises: [
        {
          added: 'b1',
          id: 1,
          name: 'Bench press',
          equipment: 'barbell',
          previous: [{ weightKg: 80, reps: 8 }],
          best: 80,
          bestReps: 8,
          sets: [{ weight: '80', reps: '8', rir: '', done: false }],
        },
      ],
    }),
  );

test("offline, a look at Calories mid-rest doesn't stop the rest timer", async () => {
  localStorage.setItem('user-id', '7');
  saveDraft7();
  refresh.mockRejectedValue(serverDown);
  render(<App />);
  fireEvent.click(await screen.findByRole('button', { name: 'Set 1 done' }));
  expect(screen.getByRole('timer', { name: 'Rest time left' })).toBeTruthy();
  tap('Calories');
  await heading('Today');
  tap('Workout');
  expect(screen.getByRole('timer', { name: 'Rest time left' }), 'still resting').toBeTruthy();
  localStorage.removeItem('workout-draft-7');
});

test('back online after an offline workout, logging out opens the login form', async () => {
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
  try {
    localStorage.setItem('user-id', '7');
    saveDraft7();
    refresh.mockRejectedValueOnce(serverDown).mockResolvedValue(signedIn);
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: 'Set 1 done' }));
    tap('Finish');
    expect(screen.getByText(/saved on this phone/)).toBeTruthy();
    await act(async () => vi.advanceTimersByTime(30_000));
    fireEvent.click(await screen.findByRole('button', { name: /^Account/ }));
    await heading('Account');
    tap('Log out');
    await heading('Log in');
  } finally {
    vi.useRealTimers();
  }
});

test("someone else's cookie on the way back closes the offline workout, so it isn't saved as theirs", async () => {
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
  try {
    localStorage.setItem('user-id', '7');
    saveDraft7();
    refresh
      .mockRejectedValueOnce(serverDown)
      .mockResolvedValue({ ...signedIn, accessToken: tokenFor('8') });
    render(<App />);
    await screen.findByRole('button', { name: 'Set 1 done' });
    await act(async () => vi.advanceTimersByTime(30_000));
    expect(screen.queryByRole('button', { name: 'Set 1 done' })).toBeNull();
    expect(localStorage.getItem('workout-draft-8')).toBeNull();
    expect(localStorage.getItem('workout-draft-7'), "7's workout waits for 7").not.toBeNull();
  } finally {
    vi.useRealTimers();
    localStorage.removeItem('workout-draft-7');
  }
});

test('signed in again while a food is half typed offline: it stays, and Add then opens Calories', async () => {
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
  try {
    localStorage.setItem('user-id', '7');
    refresh.mockRejectedValueOnce(serverDown).mockResolvedValue(signedIn);
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: 'Calories' }));
    const lunch = screen.getByRole('region', { name: 'Lunch' });
    fireEvent.click(within(lunch).getByRole('button', { name: 'Add food to Lunch' }));
    fireEvent.change(screen.getByLabelText('Food'), { target: { value: 'Oats' } });
    await act(async () => vi.advanceTimersByTime(30_000));
    await waitFor(() => expect(refresh).toHaveBeenCalledTimes(2));
    expect(screen.getByLabelText('Food').value, 'not thrown away').toBe('Oats');
    fireEvent.change(screen.getByLabelText('Calories'), { target: { value: '300' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    await heading('Calories');
    // Queued after the sign-in's upload, so opening Calories sends it
    await waitFor(() =>
      expect(addFood).toHaveBeenCalledWith(
        signedIn.accessToken,
        expect.objectContaining({ meal: 'lunch', name: 'Oats', kcal: 300 }),
      ),
    );
  } finally {
    vi.useRealTimers();
  }
});

test('offline, Calories picked while the sign-in is on its way: Calories opens once it lands', async () => {
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
  try {
    localStorage.setItem('user-id', '7');
    let land;
    refresh.mockRejectedValueOnce(serverDown).mockReturnValueOnce(new Promise((r) => (land = r)));
    render(<App />);
    await screen.findByRole('button', { name: 'Start workout' });
    await act(async () => vi.advanceTimersByTime(30_000));
    tap('Calories');
    await heading('Today');
    await act(async () => land(signedIn));
    await heading('Calories');
  } finally {
    vi.useRealTimers();
  }
});

test('the privacy policy opens at /privacy without logging in', async () => {
  window.history.replaceState(null, '', '/privacy');
  onTestFinished(() => window.history.replaceState(null, '', '/'));
  render(<App />);
  await heading('Privacy policy');
  expect(await screen.findAllByText(/support@repnetic\.app/)).toBeTruthy();
  expect(screen.getByRole('link', { name: /Repnetic/ }).getAttribute('href')).toBe('/');
});

test('the page the marketing emails link to opens without logging in', async () => {
  window.history.replaceState(null, '', '/unsubscribe');
  onTestFinished(() => window.history.replaceState(null, '', '/'));
  render(<App />);
  await heading('Unsubscribe');
  expect(await screen.findByLabelText('Email address')).toBeTruthy();
});

test('the free tools open at /tools without logging in', async () => {
  window.history.replaceState(null, '', '/tools');
  onTestFinished(() => window.history.replaceState(null, '', '/'));
  render(<App />);
  await heading('Free gym calculators');
  expect(await screen.findByRole('button', { name: 'One-rep max' })).toBeTruthy();
});

test('an address the app doesn’t have says so, with a way home', async () => {
  window.history.replaceState(null, '', '/no-such-page');
  onTestFinished(() => window.history.replaceState(null, '', '/'));
  render(<App />);
  await heading('Page not found');
  expect(screen.getByText(/nothing at this address/)).toBeTruthy();
  expect(screen.queryByLabelText('Email address')).toBeNull();
  expect(screen.getByRole('link', { name: /Repnetic/ }).getAttribute('href')).toBe('/');
});

test('while the "Stay logged in" cookie is tried, the logo shows instead of a blank screen', async () => {
  refresh.mockReturnValue(new Promise(() => {}));
  render(<App />);
  expect(screen.getByText('Repnetic')).toBeTruthy();
  expect(screen.queryByLabelText('Email address')).toBeNull();
});

// Signed in as member 7, whose profile has these PT fields; later loads of it answer the plain one
async function signedInWith(...pt) {
  for (const fields of pt)
    getProfile.mockResolvedValueOnce({
      firstName: 'Ana',
      email: 'ana@x.com',
      plus: false,
      privacyAccepted: POLICY_VERSION,
      ...fields,
    });
  refresh.mockResolvedValue({ accessToken: tokenFor('7'), isAdmin: false, twoFactor: false });
  render(<App />);
  await screen.findByText('Ana', { selector: '.nav-name' });
}

// A reload before /account answers: last visit's plan and name, so the tabs and name don't pop in
test("a reload shows the plan and name saved last time, only ever the same member's", async () => {
  const answer = getProfile.getMockImplementation();
  getProfile.mockImplementation(() => new Promise(() => {}));
  onTestFinished(() => getProfile.mockImplementation(answer));
  refresh.mockResolvedValue({ accessToken: tokenFor('7'), isAdmin: false, twoFactor: false });
  const saved = {
    plus: true,
    isCoach: true,
    firstName: 'Ana',
    lastName: 'Lima',
    email: 'ana@x.com',
  };
  localStorage.setItem('profile-saved', JSON.stringify({ ...saved, user: '8' }));
  const { unmount } = render(<App />);
  await screen.findByRole('button', { name: 'Account' });
  expect(screen.queryByRole('button', { name: 'Clients' }), "not another member's").toBeNull();
  unmount();

  localStorage.setItem('profile-saved', JSON.stringify({ ...saved, user: '7' }));
  render(<App />);
  await screen.findByText('Ana', { selector: '.nav-name' });
  screen.getByRole('button', { name: 'Clients' });
});

test('a phone too full to save the plan and name still opens the app', async () => {
  const setItem = Storage.prototype.setItem;
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (key, value) {
    if (key === 'profile-saved') throw new DOMException('full', 'QuotaExceededError');
    return setItem.call(this, key, value);
  });
  onTestFinished(() => vi.restoreAllMocks());
  refresh.mockResolvedValue({ accessToken: tokenFor('7'), isAdmin: false, twoFactor: false });
  render(
    <CrashScreen>
      <App />
    </CrashScreen>,
  );
  await screen.findByText('Ana', { selector: '.nav-name' });
  await heading('Dashboard');
  expect(screen.queryByRole('alert'), 'no crash screen').toBeNull();
});

test('a PT gets a Clients tab and a member with a PT a PT tab', async () => {
  await signedInWith({ isCoach: true });
  tap('Clients');
  await heading('Clients');
  expect(screen.queryByRole('button', { name: 'PT' })).toBeNull();
});

test('a member with no PT and no invite sees neither tab, and the dashboard asks for no invites', async () => {
  await signedInWith({ isCoach: false, hasPt: false, ptInvites: 0 });
  await heading('Dashboard');
  for (const name of ['Clients', 'PT']) expect(screen.queryByRole('button', { name })).toBeNull();
  expect(getMyCoach).not.toHaveBeenCalled();
});

test("accepting a PT's invite on the dashboard brings the PT tab at once", async () => {
  getMyCoach
    .mockResolvedValueOnce({
      invites: [{ id: 5, name: 'Pat Lee', since: '2026-12-01T00:00:00Z' }],
      active: null,
    })
    // Asked again once it's accepted: the PT is theirs now
    .mockResolvedValueOnce({
      invites: [],
      active: { id: 5, name: 'Pat Lee', since: '2026-12-21T00:00:00Z' },
    });
  await signedInWith({ ptInvites: 1 }, { hasPt: true });
  await screen.findByRole('heading', { name: 'Pat Lee wants to be your PT' });
  tap('Accept');
  await screen.findByRole('button', { name: 'PT' });
  expect(answerCoach).toHaveBeenCalledWith(tokenFor('7'), 5, 'accept');
  expect(screen.queryByText(/wants to be your PT/)).toBeNull();
});

test('ending it from the PT tab asks first, then the tab goes and the dashboard shows', async () => {
  getMyCoach.mockResolvedValue({
    invites: [],
    active: { id: 3, name: 'Pat Lee', since: '2026-12-01T00:00:00Z' },
  });
  await signedInWith({ hasPt: true });
  tap('PT');
  await heading('Pat Lee');
  tap('End coaching');
  expect(answerCoach).not.toHaveBeenCalled();
  await act(async () => tap('End'));
  await heading('Dashboard');
  expect(answerCoach).toHaveBeenCalledWith(tokenFor('7'), 3, 'end');
  expect(screen.queryByRole('button', { name: 'PT' })).toBeNull();
});

test('ending it shows the dashboard even when the profile then fails to load', async () => {
  getMyCoach.mockResolvedValue({
    invites: [],
    active: { id: 3, name: 'Pat Lee', since: '2026-12-01T00:00:00Z' },
  });
  await signedInWith({ hasPt: true });
  tap('PT');
  await heading('Pat Lee');
  getProfile.mockRejectedValueOnce(new Error('No signal.'));
  tap('End coaching');
  await act(async () => tap('End'));
  await heading('Dashboard');
  expect(screen.queryByRole('button', { name: 'PT' })).toBeNull();
});

test("back on the dashboard, a PT's invite sent meanwhile shows", async () => {
  await signedInWith({ ptInvites: 0 });
  await heading('Dashboard');
  getMyCoach.mockResolvedValue({
    invites: [{ id: 5, name: 'Pat Lee', since: '2026-12-01T00:00:00Z' }],
    active: null,
  });
  tap('Calories');
  await heading('Calories');
  tap('Dashboard');
  await screen.findByRole('heading', { name: 'Pat Lee wants to be your PT' });
  expect(getMyCoach, 'the card shows the answer the visit asked for').toHaveBeenCalledTimes(1);
});

test('the bottom bar counts new messages, a PT’s on Clients and a client’s on PT', async () => {
  getUnread.mockResolvedValue([
    { id: 1, coach: true, count: 2 },
    { id: 2, coach: true, count: 1 },
    { id: 3, coach: false, count: 1 },
  ]);
  onTestFinished(() => getUnread.mockResolvedValue([]));
  await signedInWith({ isCoach: true, hasPt: true });
  await screen.findByRole('button', { name: 'Clients, 3 new messages' });
  screen.getByRole('button', { name: 'PT, 1 new message' });
});

test('after ending it the PT tab stays while messages are kept, and goes when they are deleted', async () => {
  const last = { mine: false, text: 'See you', sentAt: '2026-12-01T00:00:00Z' };
  const pat = { id: 3, name: 'Pat Lee', since: '2026-12-01T00:00:00Z', last };
  getMyCoach.mockResolvedValue({ invites: [], active: pat, past: [] });
  await signedInWith({ hasPt: true }, { hasPt: false, pastPt: true });
  tap('PT');
  await heading('Pat Lee');
  tap('End coaching');
  await act(async () => tap('End'));
  expect(await screen.findByText(/^Ended/)).toBeTruthy();
  screen.getByRole('button', { name: 'Read messages' });
  tap('Delete');
  const asked = screen.getByRole('dialog');
  expect(deleteChat).not.toHaveBeenCalled();
  await act(async () => fireEvent.click(within(asked).getByRole('button', { name: 'Delete' })));
  expect(deleteChat).toHaveBeenCalledWith(tokenFor('7'), 3);
  await heading('Dashboard');
  expect(screen.queryByRole('button', { name: 'PT' })).toBeNull();
});

// A profile load answers late: by then member 7 logged out and member 8 is signed in on this phone
async function lateProfileFor7(start) {
  let answer;
  const late = new Promise((resolve) => (answer = resolve));
  await start(late);
  fireEvent.click(await screen.findByRole('button', { name: /^Account/ }));
  await heading('Account');
  tap('Log out');
  login.mockResolvedValue({ accessToken: tokenFor('8'), isAdmin: false, twoFactor: false });
  getProfile.mockResolvedValueOnce({
    firstName: 'Bo',
    email: 'bo@x.com',
    plus: false,
    privacyAccepted: POLICY_VERSION,
  });
  fireEvent.change(await screen.findByLabelText('Email address'), {
    target: { value: 'bo@x.com' },
  });
  fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'secret' } });
  tap('Log in');
  await screen.findByText('Bo', { selector: '.nav-name' });
  await act(async () =>
    answer({ firstName: 'Ana', email: 'ana@x.com', plus: false, privacyAccepted: POLICY_VERSION }),
  );
  expect(screen.getByText('Bo', { selector: '.nav-name' })).toBeTruthy();
}

test("the last member's profile, loading as they log out, never shows for the next", async () => {
  await lateProfileFor7(async (late) => {
    getProfile.mockReturnValueOnce(late);
    refresh.mockResolvedValue({ accessToken: tokenFor('7'), isAdmin: false, twoFactor: false });
    render(<App />);
    await heading('Dashboard');
  });
});

test('a profile reloaded after ending a PT, landing after log out, never shows for the next member', async () => {
  await lateProfileFor7(async (late) => {
    getMyCoach.mockResolvedValue({
      invites: [],
      active: { id: 3, name: 'Pat Lee', since: '2026-12-01T00:00:00Z' },
    });
    await signedInWith({ hasPt: true });
    tap('PT');
    await heading('Pat Lee');
    getProfile.mockReturnValueOnce(late);
    tap('End coaching');
    await act(async () => tap('End'));
    await heading('Dashboard');
  });
});

test("What's new shows over the dashboard once, and closing it tells the API it was seen", async () => {
  const notice = { id: 4, title: 'Log food in grams', body: 'Foods have a serving size.\nTry it.' };
  getProfile.mockResolvedValueOnce({
    email: 'ana@x.com',
    plus: false,
    privacyAccepted: POLICY_VERSION,
    announcement: notice,
  });
  refresh.mockResolvedValue({ accessToken: tokenFor('7'), isAdmin: false, twoFactor: false });
  render(<App />);
  await heading('Dashboard');
  const popUp = await screen.findByRole('dialog', { name: 'Log food in grams' });
  within(popUp).getByText(/Foods have a serving size/);

  fireEvent.click(within(popUp).getByRole('button', { name: 'Got it' }));
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(seeAnnouncement).toHaveBeenCalledWith(expect.any(String), 4);
});

const welcome = 'Log your lifts and your food in one app.';

test('Create account opened from Log in: Back returns to Log in, and so does its own Back to login', async () => {
  render(<App />);
  await heading(welcome);
  tap('Log in');
  await heading('Log in');
  tap('New here? Create an account');
  await heading('Create account');
  act(() => window.history.back());
  await heading('Log in');
  tap('New here? Create an account');
  await heading('Create account');
  const entries = window.history.length;
  tap('Back to login');
  await heading('Log in');
  expect(window.history.length, 'a step back, not a new one').toBe(entries);
  act(() => window.history.back());
  await heading(welcome);
});

test('on the website the logo over Log in goes back to the Welcome page', async () => {
  render(<App />);
  await heading(welcome);
  tap('Log in');
  await heading('Log in');
  tap('Repnetic');
  await heading(welcome);
});

test('a new page opens at its top, not where the last one was scrolled to', async () => {
  const scrollTo = vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
  render(<App />);
  await heading(welcome);
  tap('Sign up');
  await heading('Create account');
  expect(scrollTo).toHaveBeenCalledWith(0, 0);
});

test('tapping the tab already open adds no step for Back to undo', async () => {
  refresh.mockResolvedValue(signedIn);
  render(<App />);
  await heading('Dashboard');
  tap('Workout');
  await heading('Workout');
  const entries = window.history.length;
  tap('Workout');
  expect(window.history.length).toBe(entries);
  act(() => window.history.back());
  await heading('Dashboard');
});

test('a page opened from Account: its Account button steps back, so Back then leaves Account', async () => {
  refresh.mockResolvedValue(signedIn);
  render(<App />);
  await heading('Dashboard');
  fireEvent.click(screen.getByRole('button', { name: /^Account/ }));
  await heading('Account');
  fireEvent.click(screen.getByRole('button', { name: /^Terms/ }));
  await heading('Terms');
  const entries = window.history.length;
  tap('Back to Account');
  await heading('Account');
  expect(window.history.length, 'a step back, not a new one').toBe(entries);
  act(() => window.history.back());
  await heading('Dashboard');
});

test("a reload of the new-password form keeps it; once it's left, a reload doesn't bring it back", async () => {
  window.history.replaceState(null, '', '/#reset=abc');
  render(<App />);
  await heading('New password');
  cleanup(); // a reload
  render(<App />);
  await heading('New password');
  fireEvent.change(screen.getByLabelText('New password'), { target: { value: 'a-long-new-one' } });
  await act(async () => tap('Save new password'));
  expect(resetPassword, 'with the link from before the reload').toHaveBeenCalledWith(
    'abc',
    'a-long-new-one',
    undefined,
  );
  await heading('Log in');
  cleanup();
  render(<App />);
  await heading('Log in');
  expect(sessionStorage.getItem('reset')).toBeNull();
});

// Signed in as member 7 with `n` finished workouts, the newest first: "Workout 1", "Workout 2"...
function withWorkouts(n) {
  refresh.mockResolvedValue({ accessToken: tokenFor('7'), isAdmin: false, twoFactor: false });
  const list = Array.from({ length: n }, (_, i) => ({
    id: i + 1,
    name: `Workout ${i + 1}`,
    date: '2026-12-10T09:00:00Z',
    sets: 1,
    notes: 'Knee sore',
    durationSec: 60,
  }));
  getWorkouts.mockImplementation(() => Promise.resolve([...list]));
  getWorkout.mockImplementation((_token, id) =>
    Promise.resolve({
      ...list.find((w) => w.id === id),
      exercises: [
        {
          exerciseId: 4,
          name: 'Bench Press',
          equipment: 'barbell',
          supersetWithNext: false,
          notes: null,
          sets: [{ weightKg: 80, reps: 8, rir: null, side: null, type: null }],
        },
      ],
    }),
  );
  onTestFinished(() => {
    getWorkouts.mockReset().mockResolvedValue([]);
    getWorkout.mockReset();
    updateWorkout.mockReset();
  });
  return list;
}

// The last workout, open for editing from the dashboard
async function editLast() {
  fireEvent.click(await screen.findByRole('button', { name: /^Workout 1/ }));
  await screen.findByRole('button', { name: 'Do this again' });
  fireEvent.click(screen.getByRole('button', { name: /^More|options/i }));
  fireEvent.click(await screen.findByRole('button', { name: 'Edit' }));
  return screen.findByLabelText('Workout name');
}

test('Back from a workout keeps History as it was: every workout still showing', async () => {
  withWorkouts(40);
  render(<App />);
  const rows = () =>
    within(screen.getByRole('region', { name: 'History' })).getAllByRole('button', {
      name: /^Workout /,
    });
  fireEvent.click(await screen.findByRole('button', { name: 'Show all workouts' }));
  expect(rows()).toHaveLength(40);
  fireEvent.click(rows()[30]);
  await screen.findByRole('button', { name: 'Do this again' });
  act(() => window.history.back());
  await screen.findByRole('region', { name: 'History' });
  expect(rows()).toHaveLength(40);
});

test("Back after someone else logs in doesn't open the last member's workout", async () => {
  withWorkouts(1);
  render(<App />);
  await editLast();
  expect(JSON.stringify(window.history.state), 'only its id is kept').not.toContain('Knee sore');
  fireEvent.click(screen.getByRole('button', { name: /^Account/ }));
  await heading('Account');
  tap('Log out');
  await heading('Log in');
  getWorkouts.mockResolvedValue([]);
  getWorkout.mockRejectedValue(new Error('Workout not found.'));
  login.mockResolvedValue({ accessToken: tokenFor('8'), isAdmin: false, twoFactor: false });
  fireEvent.change(screen.getByLabelText('Email address'), { target: { value: 'ben@x.com' } });
  fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'secret' } });
  tap('Log in');
  await waitFor(() => expect(screen.queryByLabelText('Password')).toBeNull());
  act(() => window.history.back());
  expect(await screen.findByText('Workout not found.')).toBeTruthy();
  expect(screen.queryByLabelText('Workout name')).toBeNull();
});

test('Forward after saving an edit shows the saved workout, not the edit as it was before', async () => {
  const [workout] = withWorkouts(1);
  updateWorkout.mockImplementation((_token, _id, body) => {
    workout.name = body.name;
    return Promise.resolve({});
  });
  render(<App />);
  fireEvent.change(await editLast(), { target: { value: 'Leg day' } });
  tap('Save changes');
  await screen.findByRole('button', { name: 'Do this again' });
  await waitFor(() => expect(window.history.state.views.dashEdit).toBeUndefined());
  act(() => window.history.forward());
  await waitFor(() => expect(window.history.state.views.dashEdit).toBe(1));
  expect(await heading('Leg day')).toBeTruthy();
  expect(screen.queryByLabelText('Workout name')).toBeNull();
});

// A browser that has said yes to notifications, with a service worker and an address of its own
function withPush() {
  const worker = new EventTarget();
  const sub = {
    endpoint: 'https://push.test/1',
    options: { applicationServerKey: new Uint8Array([4, 8]).buffer },
    unsubscribe: vi.fn(() => Promise.resolve(true)),
    toJSON: () => ({ endpoint: sub.endpoint }),
  };
  const registration = {
    getNotifications: () => Promise.resolve([]),
    pushManager: { getSubscription: () => Promise.resolve(sub) },
  };
  worker.ready = Promise.resolve(registration);
  worker.getRegistration = () => worker.ready;
  Object.defineProperty(navigator, 'serviceWorker', { value: worker, configurable: true });
  vi.stubGlobal('PushManager', class {});
  vi.stubGlobal('Notification', { permission: 'granted' });
  localStorage.setItem('push-7', 'on');
  onTestFinished(() => {
    vi.unstubAllGlobals();
    delete navigator.serviceWorker;
    localStorage.removeItem('push-7');
  });
  return { sub, worker };
}
const signedInAs = (profile) => {
  refresh.mockResolvedValue({ accessToken: tokenFor('7'), isAdmin: false });
  getProfile.mockResolvedValueOnce({
    email: 'a@x.com',
    privacyAccepted: POLICY_VERSION,
    ...profile,
  });
};
const pat = { invites: [], active: { id: 5, name: 'Pat Lee', since: '2026-12-01' }, past: [] };
const chat = () => screen.findByRole('dialog');

test('a notification tapped with the app closed opens its chat, once', async () => {
  signedInAs({ hasPt: true });
  getMyCoach.mockResolvedValue(pat);
  window.history.replaceState(null, '', '/?chat=5&page=coach');
  render(<App />);
  expect(within(await chat()).getByRole('heading', { name: 'Pat Lee' })).toBeTruthy();
  expect(window.location.search, 'out of the address bar').toBe('');
  fireEvent.click(within(await chat()).getByRole('button', { name: 'Close' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  tap('Dashboard');
  await heading('Dashboard');
  tap('PT');
  await heading('Pat Lee');
  expect(screen.queryByRole('dialog'), 'not again').toBeNull();
});

test('an address with some other page in it is only the dashboard', async () => {
  signedInAs({ hasPt: true });
  window.history.replaceState(null, '', '/?chat=5&page=admin');
  render(<App />);
  await heading('Dashboard');
});

test('a notification tapped with the app open goes to its chat', async () => {
  const { worker } = withPush();
  signedInAs({ isCoach: true });
  getClients.mockResolvedValue([
    { id: 9, name: 'Sam Lee', email: 'sam@x.com', status: 'active', since: '2026-12-01' },
  ]);
  render(<App />);
  await heading('Dashboard');
  await act(async () =>
    worker.dispatchEvent(new MessageEvent('message', { data: { chat: 9, page: 'clients' } })),
  );
  expect(within(await chat()).getByRole('heading', { name: 'Sam Lee' })).toBeTruthy();
});

test('a reminder to weigh in opens Account on the Weight pop-up, on a second tap too', async () => {
  const { worker } = withPush();
  signedInAs({});
  render(<App />);
  await heading('Dashboard');
  const tapped = () =>
    act(async () =>
      worker.dispatchEvent(new MessageEvent('message', { data: { remind: 'weigh' } })),
    );
  await tapped();
  await heading('Account');
  const pop = await screen.findByRole('dialog', { name: 'Weight' });
  fireEvent.click(within(pop).getByRole('button', { name: 'Done' }));
  expect(screen.queryByRole('dialog', { name: 'Weight' })).toBeNull();
  await tapped();
  await screen.findByRole('dialog', { name: 'Weight' });
});

test('with notifications on, opening the app signs this browser up again and logging out ends it', async () => {
  const { sub } = withPush();
  signedInAs({ hasPt: true });
  getPushKey.mockResolvedValue({ key: 'BAg' });
  render(<App />);
  await heading('Dashboard');
  await waitFor(() =>
    expect(savePush).toHaveBeenCalledWith(tokenFor('7'), {
      endpoint: sub.endpoint,
      messages: true,
    }),
  );
  expect(sub.unsubscribe).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: /^Account/ }));
  await heading('Account');
  tap('Log out');
  await waitFor(() => expect(sub.unsubscribe).toHaveBeenCalled());
});
