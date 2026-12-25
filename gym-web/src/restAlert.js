import { Capacitor } from '@capacitor/core';
import { Haptics, ImpactStyle, NotificationType } from '@capacitor/haptics';
import { LocalNotifications } from '@capacitor/local-notifications';
import { t } from './text.js';

// The iPhone app tells the member when a rest is over, even with the phone locked in a pocket.
// The website can't (a home-screen web app has no timed notifications), so these do nothing there
const native = Capacitor.isNativePlatform();
const ID = 1; // one rest at a time, so a new one replaces it

// Schedules "Rest over" for `at` (ms). Asks for permission the first time; a no means no alerts
export async function scheduleRestEnd(at) {
  if (!native) return;
  try {
    const { display } = await LocalNotifications.requestPermissions();
    if (display !== 'granted') return;
    await LocalNotifications.cancel({ notifications: [{ id: ID }] });
    await LocalNotifications.schedule({
      notifications: [
        {
          id: ID,
          title: t('restAlert.restOver'),
          body: t('restAlert.timeForYourNextSet'),
          schedule: { at: new Date(at), allowWhileIdle: true },
        },
      ],
    });
  } catch {
    // An alert that can't be scheduled must never stop the workout
  }
}

export function cancelRestEnd() {
  if (native) LocalNotifications.cancel({ notifications: [{ id: ID }] }).catch(() => {});
}

// A buzz when a rest ends with the app open, where the notification may not show. On the website only
// Android phones can (iPhones have no navigator.vibrate)
export function restBuzz() {
  if (native) Haptics.notification({ type: NotificationType.Success }).catch(() => {});
  else navigator.vibrate?.(300);
}

// Keeps the screen on until the function it returns is called. Does nothing in the phone apps, whose
// notification shows on the lock screen, or in a browser without wake locks
export function keepAwake() {
  if (native || !navigator.wakeLock) return () => {};
  let lock = null;
  let over = false;
  const hold = async () => {
    if (document.visibilityState !== 'visible') return;
    // Refused in battery saver: the screen then locks as usual
    const got = await navigator.wakeLock.request('screen').catch(() => null);
    if (over) got?.release();
    else lock = got;
  };
  hold();
  // The browser lets go of it whenever the page is hidden
  document.addEventListener('visibilitychange', hold);
  return () => {
    over = true;
    document.removeEventListener('visibilitychange', hold);
    lock?.release();
  };
}

// A ticked set: a light tap the finger feels as the tick lands, and a success buzz for a PR
export function tickBuzz(pr) {
  if (!native) return;
  (pr
    ? Haptics.notification({ type: NotificationType.Success })
    : Haptics.impact({ style: ImpactStyle.Light })
  ).catch(() => {});
}
