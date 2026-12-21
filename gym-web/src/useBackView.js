import { useEffect, useRef, useState } from 'react';

// Set while a close()'s Back is on its way: an open() meanwhile waits for it
let backing = null;
// True while that Back is on its way: it's the app's, not the member's (useModal.js lets it by)
export const closingView = () => backing !== null;

// A view inside a page (a past workout, the routine editor, an Admin tab), kept in the browser's
// history under `key`: Back returns to the view it was opened from, and a reload reopens it.
// `valid` says whether a view read back from history can still open (a finished workout can't)
export default function useBackView(key, initial, valid = () => true) {
  const read = (state) => {
    const v = state?.views?.[key];
    return v !== undefined && valid(v) ? v : initial;
  };
  const [view, setView] = useState(() => read(window.history.state));
  // The listener reads with this render's `valid`
  const latest = useRef(read);
  useEffect(() => {
    latest.current = read;
  });
  // An open() waiting for a close()'s Back to land: that Back is the app's, not the member's
  const waiting = useRef(null);
  useEffect(() => {
    const onBack = (e) => waiting.current || setView(latest.current(e.state));
    window.addEventListener('popstate', onBack);
    return () => window.removeEventListener('popstate', onBack);
  }, []);

  // replace: in place of this view (Do this again: Finish then goes back to the list, not the workout)
  function open(next, { replace = false } = {}) {
    const record = () => {
      const here = window.history.state ?? {};
      const entry = { ...here, views: { ...here.views, [key]: next } };
      if (replace) window.history.replaceState(entry, '');
      else window.history.pushState(entry, '');
      // After the push, so the view left keeps its place for Back
      window.scrollTo(0, 0);
    };
    setView(next);
    // A close() just now: its Back hasn't landed yet, and would undo this step instead. Unless this
    // view is closed again meanwhile (close() then clears `waiting`)
    if (backing) {
      const wait = () => {
        if (waiting.current !== wait) return;
        waiting.current = null;
        record();
      };
      waiting.current = wait;
      backing.then(wait);
    } else record();
  }

  // Back to the view this one was opened from, as the browser's Back would: no extra step in history.
  // The view changes now; Back's own event comes a moment later and agrees
  function close() {
    setView(initial);
    // Opened while an earlier Back was on its way, so not in history yet: that Back is enough
    if (waiting.current) {
      waiting.current = null;
      return;
    }
    if (window.history.state?.views?.[key] === undefined) return;
    backing ??= new Promise((done) =>
      window.addEventListener(
        'popstate',
        () => {
          backing = null;
          done();
        },
        { once: true },
      ),
    );
    window.history.back();
  }

  return [view, open, close];
}
