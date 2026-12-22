import { useSyncExternalStore } from 'react';
import { dayKey } from './week';

// A home-screen app stays open for days, so the page is told when it's looked at again, and each
// minute for a screen left on past midnight
function watch(onChange) {
  const timer = setInterval(onChange, 60_000);
  const events = ['visibilitychange', 'pageshow', 'focus'];
  for (const e of events) window.addEventListener(e, onChange);
  return () => {
    clearInterval(timer);
    for (const e of events) window.removeEventListener(e, onChange);
  };
}

// Today as YYYY-MM-DD in the phone's own time zone. The component draws again when the day changes
export default function useToday() {
  return useSyncExternalStore(watch, () => dayKey(new Date()));
}
