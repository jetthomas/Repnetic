// When a rest ends with the site open. Only Android phones can buzz (iPhones have no navigator.vibrate),
// and a website can't alert a locked phone, so the screen is kept on (keepAwake)
export const restBuzz = () => navigator.vibrate?.(300);

// Keeps the screen on until the function it returns is called. Does nothing in a browser without wake locks
export function keepAwake() {
  if (!navigator.wakeLock) return () => {};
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
