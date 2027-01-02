import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { expect, onTestFinished, test, vi } from 'vitest';
import AccountScreen from './AccountScreen';
import { changeEmail, changePassword, eraseAccount, putMarketing, putName } from './api';
import { restSeconds, rirShown } from './Draft';
import { weightUnit } from './units';
import { recipesShown } from './recipes';
import { waterGoal } from './water';
import { weighInEvery } from './weighIn';

vi.mock('./api', () => ({
  eraseAccount: vi.fn(() => Promise.resolve()),
  putName: vi.fn(() => Promise.resolve()),
  putMarketing: vi.fn(() => Promise.resolve()),
  changeEmail: vi.fn(() => Promise.resolve()),
  changePassword: vi.fn(() => Promise.resolve({ accessToken: 'new token' })),
  // The Measurements section's cards
  getWeights: vi.fn(() => Promise.resolve([])),
  getGoalWeight: vi.fn(() => Promise.resolve({ kg: null })),
  getReminders: vi.fn(() => Promise.resolve({ train: null, weigh: null })),
  getMeasurements: vi.fn(() => Promise.resolve([])),
}));

const token = `x.${btoa(JSON.stringify({ sub: '7' }))}.y`;
const profile = (o = {}) => ({
  firstName: 'Ana',
  lastName: 'Lima',
  email: 'ana@x.com',
  membershipEndsAt: '2026-12-31T00:00:00Z',
  ...o,
});
function renderAccount(props = {}) {
  const callbacks = {
    onOpen: vi.fn(),
    onTabChanged: vi.fn(),
    onSignedOut: vi.fn(),
  };
  render(
    <AccountScreen
      token={token}
      isAdmin={false}
      has2fa={false}
      plus={false}
      profile={profile()}
      tabs={{ workout: true, calories: true }}
      onProfileChanged={vi.fn()}
      onTokenChanged={vi.fn()}
      onLogOut={vi.fn()}
      {...callbacks}
      {...props}
    />,
  );
  return callbacks;
}
const button = (name) => screen.queryByRole('button', { name });

// A reload: until the profile comes, every card keeps its place and the Plus card stays quiet, so
// nothing jumps or flashes white when it arrives
test('while the profile loads, the page holds its shape', () => {
  renderAccount({ profile: null, plus: undefined });
  const plusCard = screen.getByRole('heading', { name: 'Repnetic Plus' }).closest('section');
  expect(plusCard.classList.contains('plus')).toBe(false);
  screen.getByRole('heading', { name: 'Name and sign-in' });
  expect(button('Change name').disabled).toBe(true);
  expect(button('Change email').disabled).toBe(true);
});

test('a member known to be on the free plan sees Upgrade at once, before the profile loads', () => {
  renderAccount({ profile: null });
  expect(button('Upgrade')).toBeTruthy();
  expect(screen.getByRole('region', { name: 'Repnetic Plus' }).classList.contains('plus')).toBe(
    true,
  );
});

// The last column: the card is the white one, as there's something to do (join, or fix a payment)
test.each([
  ['an admin', { isAdmin: true, plus: true }, 'Included free for admins.', [], false],
  // Paid up: a quiet card with a link to manage it
  ['a paid member', { plus: true, status: 'active' }, /^Paid until/, ['Manage membership'], false],
  [
    'a trial',
    { plus: true, status: 'trialing' },
    /^Free trial until/,
    ['Manage membership'],
    false,
  ],
  // Plus with no payment behind it (given by hand) is paid up too, not offered Upgrade
  ['Plus with no payment', { plus: true }, /^Paid until/, ['Manage membership'], false],
  [
    'a failed payment',
    { plus: true, status: 'past_due' },
    'Your last payment failed. Update your card to keep Plus.',
    ['Manage membership'],
    true,
  ],
  ['a free member', { plus: false }, /^Barcode scanner/, ['Upgrade'], true],
  [
    'a cancelled member',
    { plus: false, status: 'canceled' },
    /^Barcode scanner/,
    ['Upgrade'],
    true,
  ],
  [
    'a paused membership',
    { plus: false, status: 'paused' },
    /^Barcode scanner/,
    ['Manage membership'],
    true,
  ],
])('the Plus card for %s', (_, { status, ...props }, line, actions, white) => {
  renderAccount({ ...props, profile: profile({ membershipStatus: status }) });
  expect(screen.getByText(line)).toBeTruthy();
  for (const name of ['Purchased', 'Upgrade', 'Manage membership']) {
    expect(button(name) !== null, name).toBe(actions.includes(name));
  }
  const card = screen.getByRole('region', { name: 'Repnetic Plus' });
  expect(card.classList.contains('plus'), 'white').toBe(white);
});

test('preferences are saved where the workout and weight screens read them', () => {
  renderAccount();
  fireEvent.change(screen.getByLabelText('Weight unit'), { target: { value: 'lb' } });
  expect(weightUnit()).toBe('lb');
  fireEvent.change(screen.getByLabelText(/^Default rest/), { target: { value: '120' } });
  expect(restSeconds()).toBe(120);
  expect(weighInEvery(), 'every day until changed').toBe(1);
  fireEvent.change(screen.getByLabelText(/^Weigh in/), { target: { value: '3' } });
  expect(weighInEvery()).toBe(3);
  // In fl oz, as lb was chosen above
  expect(screen.getByRole('option', { name: '68 oz' })).toBeTruthy();
  fireEvent.change(screen.getByLabelText(/^Water goal/), { target: { value: '3000' } });
  expect(waterGoal()).toBe(3000);
  fireEvent.click(screen.getByRole('switch', { name: /^Show RIR on sets/ }));
  expect(rirShown()).toBe(true);
  fireEvent.click(screen.getByRole('switch', { name: /^Recipes/ }));
  expect(recipesShown(), 'off until switched on').toBe(true);
});

test('the tab switches tell App, which keeps them', () => {
  const app = renderAccount();
  fireEvent.click(screen.getByRole('switch', { name: /^Calories tab/ }));
  expect(app.onTabChanged).toHaveBeenLastCalledWith('calories', false);
  fireEvent.click(screen.getByRole('switch', { name: /^Workout tab/ }));
  expect(app.onTabChanged).toHaveBeenLastCalledWith('workout', false);
});

test('the Your data rows open their pages, and admins also get Manage users', () => {
  const app = renderAccount({ isAdmin: true });
  fireEvent.click(button(/^My exercises/));
  fireEvent.click(button(/^Progress/));
  fireEvent.click(button(/^Import workouts/));
  fireEvent.click(button(/^Manage users/));
  expect(app.onOpen.mock.calls.map((c) => c[0])).toEqual([
    'exercises',
    'progress',
    'import',
    'admin',
  ]);
});

test('members other than admins have no Manage users row', () => {
  renderAccount();
  expect(button(/^Manage users/)).toBeNull();
});

// The copies of their exercises and foods go as at any log out (App.test.jsx)
test('deleting the account takes the workout in progress and the waiting uploads off this phone', async () => {
  localStorage.setItem('workout-draft-7', '{"name":"Push"}');
  localStorage.setItem('outbox', JSON.stringify([{ userId: '7', workout: {} }]));
  const app = renderAccount();
  fireEvent.click(button('Delete'));
  fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'secret' } });
  fireEvent.click(button('Delete account forever'));
  await waitFor(() => expect(app.onSignedOut).toHaveBeenCalled());
  expect(eraseAccount).toHaveBeenCalledWith(token, { password: 'secret' });
  expect(localStorage.getItem('workout-draft-7')).toBeNull();
  expect(JSON.parse(localStorage.getItem('outbox') ?? '[]')).toEqual([]);
});

test('a member changes their name, and App gets the trimmed new one', async () => {
  const onProfileChanged = vi.fn();
  renderAccount({ onProfileChanged });
  const row = screen.getByRole('region', { name: 'Settings' });
  fireEvent.click(within(row).getByRole('button', { name: 'Change name' }));
  expect(screen.getByLabelText('Last name').value).toBe('Lima');
  fireEvent.change(screen.getByLabelText('First name'), { target: { value: ' Bo ' } });
  fireEvent.click(button('Save'));
  expect(await screen.findByText('Name saved.')).toBeTruthy();
  expect(putName).toHaveBeenCalledWith(token, ' Bo ', 'Lima');
  expect(onProfileChanged.mock.calls[0][0]({ email: 'ana@x.com' })).toEqual({
    email: 'ana@x.com',
    firstName: 'Bo',
    lastName: 'Lima',
  });
});

test('a member with no name is offered Add', () => {
  renderAccount({ profile: profile({ firstName: null, lastName: null }) });
  expect(screen.getByText('Not added yet')).toBeTruthy();
  expect(button('Add name')).toBeTruthy();
});

test('changing email only sends a link, and says why when it is refused', async () => {
  renderAccount();
  const row = screen.getByRole('region', { name: 'Settings' });
  fireEvent.click(within(row).getByRole('button', { name: 'Change email' }));
  changeEmail.mockRejectedValueOnce(new Error('Another account already uses that email.'));
  fireEvent.change(screen.getByLabelText('New email address'), { target: { value: 'bo@x.com' } });
  fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'secret' } });
  fireEvent.click(button('Send link'));
  expect(await screen.findByText('Another account already uses that email.')).toBeTruthy();
  fireEvent.click(button('Send link'));
  expect(await screen.findByText(/^We've sent a link to bo@x.com/)).toBeTruthy();
  expect(changeEmail).toHaveBeenLastCalledWith(token, 'bo@x.com', { password: 'secret' });
});

test('changing the password keeps this device signed in, and says it worked', async () => {
  const onTokenChanged = vi.fn();
  renderAccount({ profile: profile({ hasPassword: true }), onTokenChanged });
  fireEvent.click(button('Change password'));
  fireEvent.change(screen.getByLabelText('Current password'), { target: { value: 'secret' } });
  fireEvent.change(screen.getByLabelText('New password'), { target: { value: 'a-new-secret-1' } });
  fireEvent.submit(screen.getByLabelText('New password').closest('form'));
  const said = await screen.findByText('Password changed. Other devices have been logged out.');
  // Under the Password row, not at the top of the page, which a phone has scrolled away
  expect(said.closest('.row-panel').previousElementSibling.textContent).toMatch(/^Password/);
  expect(changePassword).toHaveBeenCalledWith(token, 'secret', 'a-new-secret-1');
  expect(onTokenChanged).toHaveBeenCalledWith('new token');
  expect(screen.queryByLabelText('Current password')).toBeNull();
});

test.each([
  ['their initials until they add a photo', {}, 'AL', null],
  ['their photo once they have one', { avatar: 'QUJD' }, '', 'data:image/jpeg;base64,QUJD'],
])('the profile card shows %s', (_, extra, text, src) => {
  renderAccount({ profile: profile(extra) });
  const photo = document.querySelector('.profile-avatar');
  expect(photo.textContent).toBe(text);
  expect(photo.querySelector('img')?.getAttribute('src') ?? null).toBe(src);
});

test('Weight and Body measurements open from a section of their own, each in a pop-up for today', async () => {
  renderAccount();
  const section = screen.getByRole('region', { name: 'Progress and measurements' });
  fireEvent.click(within(section).getByRole('button', { name: /^Weight/ }));
  const sheet = screen.getByRole('dialog', { name: 'Weight' });
  expect(await within(sheet).findByLabelText("Today's weight (kg)")).toBeTruthy();
  fireEvent.click(within(sheet).getByRole('button', { name: 'Done' }));
  expect(screen.queryByRole('dialog')).toBeNull();
  fireEvent.click(within(section).getByRole('button', { name: /^Body measurements/ }));
  const body = screen.getByRole('dialog', { name: 'Body measurements' });
  expect(document.activeElement, 'ready to type').toBe(body.querySelector('#measurement'));
});

// A browser that can have notifications; `answer` is what the member tells it
function withPush(answer) {
  vi.stubGlobal('PushManager', class {});
  vi.stubGlobal('Notification', {
    permission: 'default',
    requestPermission: vi.fn(async () => (Notification.permission = answer)),
  });
  Object.defineProperty(navigator, 'serviceWorker', { value: {}, configurable: true });
  onTestFinished(() => {
    vi.unstubAllGlobals();
    delete navigator.serviceWorker;
  });
}
const pushSwitch = () => screen.queryByRole('switch', { name: /^Message notifications/ });

test('message notifications are only offered to someone who gets messages, where they can work', () => {
  renderAccount({ profile: profile({ hasPt: true }) });
  expect(pushSwitch(), 'no such thing in this browser').toBeNull();
  cleanup();
  withPush('granted');
  renderAccount();
  expect(pushSwitch(), 'no PT and no clients').toBeNull();
  cleanup();
  renderAccount({ profile: profile({ hasPt: true }) });
  expect(pushSwitch().checked).toBe(false);
  screen.getByText('On this computer, when your PT writes');
  cleanup();
  renderAccount({ profile: profile({ isCoach: true }) });
  screen.getByText('On this computer, when a client writes');
});

test('turning it on says it is working on it, and a failure turns the switch back and says why', async () => {
  withPush('granted');
  let answer;
  navigator.serviceWorker.getRegistration = () => new Promise((resolve) => (answer = resolve));
  renderAccount({ profile: profile({ hasPt: true }) });
  await act(async () => fireEvent.click(pushSwitch()));
  screen.getByText('Turning on…');
  await act(async () => answer(undefined));
  expect(pushSwitch().checked).toBe(false);
  screen.getByText('Notifications aren’t ready yet. Reload the page, then try again.');
  screen.getByText('On this computer, when your PT writes');
});

test('a no to the browser leaves the switch off, and says where to change it', async () => {
  withPush('denied');
  renderAccount({ profile: profile({ hasPt: true }) });
  await act(async () => fireEvent.click(pushSwitch()));
  expect([pushSwitch().checked, pushSwitch().disabled]).toEqual([false, true]);
  // On the messages row, and once for the reminders
  expect(screen.getAllByText('Blocked in your browser’s settings for this site')).toHaveLength(2);
});

test('marketing emails turn on and off; a failed save puts the switch back and says why', async () => {
  let now = profile({ marketing: false });
  const onProfileChanged = vi.fn((change) => (now = change(now)));
  renderAccount({ profile: now, onProfileChanged });
  const box = () => screen.getByRole('switch', { name: /Marketing emails/, hidden: true });
  expect(box().checked).toBe(false);
  await act(async () => fireEvent.click(box()));
  expect(putMarketing).toHaveBeenLastCalledWith(token, true);
  expect(now.marketing).toBe(true);

  putMarketing.mockRejectedValueOnce(new Error("Couldn't connect."));
  await act(async () => fireEvent.click(box()));
  expect(now.marketing).toBe(false);
  expect(screen.getByText("Couldn't connect.")).toBeTruthy();
});

test("an API that doesn't have marketing emails yet: no switch", () => {
  renderAccount();
  expect(screen.queryByRole('switch', { name: /Marketing emails/, hidden: true })).toBeNull();
});
