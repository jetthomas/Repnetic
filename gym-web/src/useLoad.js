import { useCallback, useEffect, useState } from 'react';

// Each named load's last answer, for as long as the app is open: a screen opened again shows it at
// once while the fresh one loads. Per member, so App.jsx forgets them all on log out
const kept = new Map();
export const forgetLoads = () => kept.clear();

// Loads `name` ahead of time (a tab hovered with the mouse), so its screen opens full. Not if it's
// kept already: the screen loads it afresh anyway. A failure is left for the screen to show
export function prefetch(name, load) {
  if (!kept.has(name))
    load().then(
      (answer) => kept.set(name, answer),
      () => {},
    );
}

// Loads a screen's data: runs load() now, and again whenever deps change. An older, slower answer
// never replaces a newer one (a quick switch of day or range would otherwise show the wrong data).
// data is undefined until the first answer, and keeps the last good one if a reload fails.
// load() may return null to load nothing, e.g. for a card that's hidden.
// setData changes it in place after a local edit, without loading again; reload() loads it again
// after a change saved elsewhere. Both stay the same function, so an effect can depend on them.
// `name` keeps the answer (above). It names everything the answer depends on apart from the token,
// e.g. `day-${date}`: the token changes every hour, the member only on log out
export default function useLoad(load, deps, name) {
  const [data, setShown] = useState(() => kept.get(name));
  const [error, setError] = useState('');
  const [version, setVersion] = useState(0);
  useEffect(() => {
    const loading = load();
    if (!loading) return;
    let stale = false;
    loading.then(
      (answer) => {
        if (stale) return;
        if (name) kept.set(name, answer);
        setShown(answer);
        setError('');
      },
      (err) => {
        if (!stale) setError(err.message);
      },
    );
    return () => {
      stale = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- each caller's deps are checked instead (additionalHooks in eslint.config.js)
  }, [...deps, name, version]);
  const reload = useCallback(() => setVersion((v) => v + 1), []);
  // Kept too, so the screen opened again shows the edit
  const setData = useCallback(
    (next) =>
      setShown((old) => {
        const now = typeof next === 'function' ? next(old) : next;
        if (name) kept.set(name, now);
        return now;
      }),
    [name],
  );
  return { data, error, setData, reload };
}
