import { Capacitor } from '@capacitor/core';
import { deletePush, getPushKey, savePush } from './api';
import { userIdOf } from './outbox';

// Phone notifications for new messages and reminders (web push), on the website and its home-screen
// app. The API sends them (push.rs, reminders.rs) and public/sw.js shows them. Not in the App Store and Google Play apps, whose
// web views can't get them

// What this member chose on this device: 'on', 'no' (Not now, or turned off), or nothing yet
const choiceKey = (me) => `push-${me}`;
export const pushChoice = (me) => localStorage.getItem(choiceKey(me));
export const choosePush = (me, choice) => localStorage.setItem(choiceKey(me), choice);
// Whether they turned a reminder on here (Reminders.jsx), which needs notifications even with
// messages off
const remindKey = (me) => `remind-${me}`;
const remindsHere = (me) => localStorage.getItem(remindKey(me)) === 'on';

const isIPhone = () =>
  /iPhone|iPad|iPod/.test(navigator.userAgent) ||
  // An iPad says it's a Mac, but no Mac has a touch screen
  (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
export const onPhone = () => isIPhone() || /Android/.test(navigator.userAgent);

// The home-screen app, whose notifications are allowed in the phone's own Settings
export const inPhoneApp = () =>
  onPhone() && !!window.matchMedia?.('(display-mode: standalone)').matches;

// 'on', 'off', 'blocked' (they told the browser no), 'install' (an iPhone allows it only from the home
// screen), or null where there's no way to have them. On and off are for messages
export function pushState(me) {
  if (Capacitor.isNativePlatform()) return null;
  if (!('serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window)) {
    // "Safari/": a real browser, which can add to the home screen, and not another app's web view
    const browser = isIPhone() && /Safari\//.test(navigator.userAgent);
    return browser && !navigator.standalone ? 'install' : null;
  }
  if (Notification.permission === 'denied') return 'blocked';
  return Notification.permission === 'granted' && pushChoice(me) === 'on' ? 'on' : 'off';
}

const toBytes = (key) =>
  Uint8Array.from(atob(key.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));

// Each time the app opens: the browser may have a new address, and a log out or new password stops the
// old one
export async function resubscribe(token) {
  const me = userIdOf(token);
  if (pushState(me) === 'on' || (pushState(me) === 'off' && remindsHere(me)))
    await subscribe(token, pushChoice(me) === 'on');
}

// Gets this browser's address from its maker's push service, and gives it to the API. messages: false
// for one that only wants reminders
async function subscribe(token, messages) {
  const { key } = await getPushKey(token);
  const { pushManager } = await navigator.serviceWorker.ready;
  const wanted = toBytes(key);
  let sub = await pushManager.getSubscription();
  // One made with another key (the API's JWT_SECRET changed) would never get anything
  const has = new Uint8Array(sub?.options.applicationServerKey ?? []);
  if (sub && has.join() !== wanted.join()) {
    await sub.unsubscribe();
    sub = null;
  }
  sub ??= await pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: wanted });
  await savePush(token, { ...sub.toJSON(), messages });
}

// Straight from a tap, or the browser won't ask. Answers with the new pushState. `reminders`: for a
// reminder, so messages stay as they are
export async function turnOnPush(token, reminders = false) {
  const me = userIdOf(token);
  const messages = !reminders || pushChoice(me) === 'on';
  if ((await Notification.requestPermission()) !== 'granted') return pushState(me);
  // No service worker yet: the very first visit, or a development build, which has none
  if (!(await navigator.serviceWorker.getRegistration()))
    throw new Error('Notifications aren’t ready yet. Reload the page, then try again.');
  try {
    // A browser that can't reach its push service may never answer. One that's only slow still counts
    const late = new Promise((_, stop) => setTimeout(stop, 45_000, new Error('too slow')));
    const keep = () =>
      reminders ? localStorage.setItem(remindKey(me), 'on') : choosePush(me, 'on');
    await Promise.race([subscribe(token, messages).then(keep), late]);
  } catch (err) {
    if (err.status) throw err; // the API's own words
    throw new Error('Notifications didn’t turn on. Check your connection, then try again.', {
      cause: err,
    });
  }
  return pushState(me);
}

export async function turnOffPush(token) {
  const me = userIdOf(token);
  choosePush(me, 'no');
  if (remindsHere(me)) return subscribe(token, false); // the reminders still come
  await stopPush(token);
}

// Both reminders are off: nothing left to notify about, unless messages are on
export async function turnOffReminders(token) {
  const me = userIdOf(token);
  localStorage.removeItem(remindKey(me));
  if (pushChoice(me) !== 'on') await stopPush(token);
}

async function stopPush(token) {
  const endpoint = await forgetPush();
  // If this fails the address is dead already, and the API forgets it at the next message
  if (endpoint) await deletePush(token, endpoint).catch(() => {});
}

// Nobody is logged in here, or they turned it off: nothing more on this device. Never throws
export async function forgetPush() {
  try {
    navigator.clearAppBadge?.()?.catch(() => {});
    const worker = await navigator.serviceWorker?.getRegistration();
    for (const shown of (await worker?.getNotifications()) ?? []) shown.close();
    const sub = await worker?.pushManager?.getSubscription();
    await sub?.unsubscribe();
    return sub?.endpoint;
  } catch {
    // The API has stopped sending to it, whatever this browser says
  }
}

// The counts as the app has them: the number on its icon, and a notification whose chat has been
// read since goes (a reminder stays). chats: useUnread's
export async function showUnread(me, chats) {
  if (pushState(me) !== 'on') return;
  try {
    const all = chats.reduce((sum, c) => sum + c.count, 0);
    await (all ? navigator.setAppBadge?.(all) : navigator.clearAppBadge?.());
    const worker = await navigator.serviceWorker.getRegistration();
    const waiting = chats.map((c) => `chat-${c.id}`);
    for (const shown of (await worker?.getNotifications()) ?? [])
      if (shown.tag.startsWith('chat-') && !waiting.includes(shown.tag)) shown.close();
  } catch {
    // Only the icon's number is behind; the app shows the right one
  }
}

// What a tapped notification opens, from its address (/?chat=9&page=coach, /?remind=weigh) or the
// service worker's message: { id, page } for a chat, { page, weigh } for a reminder. Only the two pages
// that have chats, as anyone can write a link
export function tappedFrom(from) {
  if (from?.remind === 'train') return { page: 'workout' };
  if (from?.remind === 'weigh') return { page: 'account', weigh: true };
  const id = Number(from?.chat);
  return id > 0 && ['clients', 'coach'].includes(from.page) ? { id, page: from.page } : null;
}
