import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { deletePush, getPushKey, savePush } from './api';
import {
  pushChoice,
  pushState,
  showUnread,
  turnOffPush,
  turnOffReminders,
  turnOnPush,
} from './push';
import PushCard from './PushCard';

vi.mock('./api', () => ({ getPushKey: vi.fn(), savePush: vi.fn(), deletePush: vi.fn() }));

const token = `x.${btoa(JSON.stringify({ sub: 7 }))}.y`;
const key = (...bytes) => btoa(String.fromCharCode(...bytes)).replaceAll('=', '');
let sub; // what the browser has signed up, if anything
let shown; // the notifications on screen
let pushManager;

const signedUp = (applicationServerKey) => ({
  endpoint: 'https://push.test/1',
  options: { applicationServerKey: applicationServerKey.buffer },
  unsubscribe: vi.fn(async () => {
    sub = null;
    return true;
  }),
  toJSON: () => ({ endpoint: 'https://push.test/1', keys: { p256dh: 'p', auth: 'a' } }),
});
// `answer`: what the member tells the browser when it asks
function browser(answer, { permission = 'default', userAgent } = {}) {
  vi.stubGlobal('PushManager', class {});
  vi.stubGlobal('Notification', {
    permission,
    requestPermission: vi.fn(async () => (Notification.permission = answer)),
  });
  const worker = { pushManager, getNotifications: async () => shown };
  Object.defineProperty(navigator, 'serviceWorker', {
    value: { ready: Promise.resolve(worker), getRegistration: async () => worker },
    configurable: true,
  });
  if (userAgent) vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(userAgent);
}

beforeEach(() => {
  sub = null;
  shown = [];
  pushManager = {
    getSubscription: async () => sub,
    subscribe: vi.fn(async (o) => (sub = signedUp(o.applicationServerKey))),
  };
  getPushKey.mockResolvedValue({ key: key(4, 8) });
  savePush.mockResolvedValue();
  deletePush.mockResolvedValue();
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  delete navigator.serviceWorker;
  delete navigator.setAppBadge;
  delete navigator.clearAppBadge;
  localStorage.clear();
});
const tap = (name) => act(async () => fireEvent.click(screen.getByRole('button', { name })));
const card = () => screen.queryByRole('heading', { level: 2 })?.textContent;
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 27_3 like Mac OS X) AppleWebKit/605.1.15';

test('Turn on asks the phone, signs it up and says so; once done the card stays away', async () => {
  browser('granted');
  const { unmount } = render(<PushCard token={token} who="Sam" />);
  expect(card()).toBe('Know when Sam writes');
  expect(Notification.requestPermission, 'not before the tap').not.toHaveBeenCalled();
  await tap('Turn on');
  expect(card()).toBe('Notifications are on');
  expect(pushManager.subscribe).toHaveBeenCalledWith({
    userVisibleOnly: true,
    applicationServerKey: new Uint8Array([4, 8]),
  });
  expect(savePush).toHaveBeenCalledWith(token, { ...sub.toJSON(), messages: true });
  await tap('Done');
  expect(card()).toBeUndefined();
  unmount();
  render(<PushCard token={token} who="Sam" />);
  expect(card()).toBeUndefined();
});

test('Not now asks nothing, and is remembered for this member only', async () => {
  browser('granted');
  const { unmount } = render(<PushCard token={token} who="Sam" />);
  await tap('Not now');
  expect(card()).toBeUndefined();
  expect(Notification.requestPermission).not.toHaveBeenCalled();
  unmount();
  render(<PushCard token={`x.${btoa(JSON.stringify({ sub: 8 }))}.y`} who="Sam" />);
  expect(card()).toBe('Know when Sam writes');
});

test('a no to the phone says how to change it, and closing its question leaves the offer', async () => {
  browser('default');
  render(<PushCard token={token} who="Sam" />);
  await tap('Turn on');
  expect(card()).toBe('Know when Sam writes');
  Notification.requestPermission.mockImplementation(
    async () => (Notification.permission = 'denied'),
  );
  await tap('Turn on');
  expect(card()).toBe('Your browser is blocking notifications');
  expect(savePush).not.toHaveBeenCalled();
});

test('one that fails says so, and can be tried again', async () => {
  browser('granted');
  pushManager.subscribe.mockRejectedValueOnce(new Error('push service error'));
  render(<PushCard token={token} who="Sam" />);
  await tap('Turn on');
  screen.getByText('Notifications didn’t turn on. Check your connection, then try again.');
  expect(pushState('7')).toBe('off');
  await tap('Turn on');
  expect(card()).toBe('Notifications are on');
});

test('a push service that never answers doesn’t leave the button turning on for ever', async () => {
  vi.useFakeTimers();
  browser('granted');
  pushManager.subscribe.mockReturnValueOnce(new Promise(() => {}));
  render(<PushCard token={token} who="Sam" />);
  await tap('Turn on');
  screen.getByRole('button', { name: 'Turning on…' });
  await act(() => vi.advanceTimersByTimeAsync(45_000));
  screen.getByText('Notifications didn’t turn on. Check your connection, then try again.');
  vi.useRealTimers();
});

test('an iPhone in Safari is told to add it to the home screen; another app’s web view isn’t', () => {
  vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(`${IPHONE} Version/27.3 Safari/604.1`);
  render(<PushCard token={token} who="Sam" />);
  screen.getByText('Tap Add to Home Screen.');
  expect(screen.queryByRole('button', { name: 'Turn on' })).toBeNull();
  vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(IPHONE);
  expect(pushState('7')).toBeNull();
});

test('a sign-up made with an old key is made again', async () => {
  browser('granted');
  const old = signedUp(new Uint8Array([1, 2]));
  sub = old;
  render(<PushCard token={token} who="Sam" />);
  await tap('Turn on');
  expect(old.unsubscribe).toHaveBeenCalled();
  expect(pushManager.subscribe).toHaveBeenCalledTimes(1);
});

test('turning it off ends it here and at the API', async () => {
  browser('granted', { permission: 'granted' });
  localStorage.setItem('push-7', 'on');
  const mine = (sub = signedUp(new Uint8Array([4, 8])));
  await turnOffPush(token);
  expect(mine.unsubscribe).toHaveBeenCalled();
  expect(deletePush).toHaveBeenCalledWith(token, 'https://push.test/1');
  expect([pushState('7'), pushChoice('7')]).toEqual(['off', 'no']);
});

test('both reminders off ends notifications here, unless messages are on', async () => {
  browser('granted');
  await turnOnPush(token, true); // for a reminder only
  const { unsubscribe } = sub;
  await turnOffReminders(token);
  expect(unsubscribe).toHaveBeenCalled();
  expect(deletePush).toHaveBeenCalledWith(token, 'https://push.test/1');

  deletePush.mockClear();
  await turnOnPush(token); // for messages
  await turnOnPush(token, true);
  await turnOffReminders(token);
  expect(sub, 'messages still come').not.toBeNull();
  expect(deletePush).not.toHaveBeenCalled();
  expect(pushState('7')).toBe('on');
});

test('the icon’s number follows the app’s, and a read chat’s notification goes', async () => {
  browser('granted', { permission: 'granted' });
  localStorage.setItem('push-7', 'on');
  navigator.setAppBadge = vi.fn(async () => {});
  navigator.clearAppBadge = vi.fn(async () => {});
  shown = ['chat-1', 'chat-2'].map((tag) => ({ tag, close: vi.fn() }));
  await showUnread('7', [
    { id: 2, count: 3 },
    { id: 4, count: 1 },
  ]);
  expect(navigator.setAppBadge).toHaveBeenCalledWith(4);
  expect(shown.map((n) => n.close.mock.calls.length)).toEqual([1, 0]);
  await showUnread('7', []);
  expect(navigator.clearAppBadge).toHaveBeenCalled();
});
