import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';

// Each named load's last answer, for as long as the app is open: a screen opened again shows it at
// once while the fresh one loads. Per member, so App.jsx forgets them all on log out
const kept = new Map();
// Goes up on each log out, so a prefetch still on its way can't keep the last member's answer
let member = 0;
export const forgetLoads = () => {
  kept.clear();
  member += 1;
};

// The reload of each load on the page that failed because nothing answered: no signal (no status), or
// something in front of the API saying it's down. Reconnect.jsx loads them again. A 500 is the API's own
// fault, which trying again won't fix
const failed = new Set();
const onFailed = new Set();
const unanswered = (err) => !err.status || err.status > 500;
function setFailed(reload, down) {
  if (failed.has(reload) === down) return;
  if (down) failed.add(reload);
  else failed.delete(reload);
  for (const tell of onFailed) tell();
}
const listen = (tell) => {
  onFailed.add(tell);
  return () => onFailed.delete(tell);
};
export const useFailedLoads = () => useSyncExternalStore(listen, () => failed.size > 0);
export const reloadFailed = () => failed.forEach((reload) => reload());

// Loads `name` ahead of time (a tab hovered with the mouse), so its screen opens full. Not if it's
// kept already: the screen loads it afresh anyway. A failure is left for the screen to show
export function prefetch(name, load) {
  const loggedIn = member;
  if (!kept.has(name))
    load().then(
      (answer) => loggedIn === member && kept.set(name, answer),
      () => {},
    );
}

// Loads a screen's data: runs load() now, and again whenever deps change. An older, slower answer
// never replaces a newer one (a quick switch of day or range would otherwise show the wrong data).
// data is undefined until the first answer, and keeps the last good one if a reload fails.
// load() may return null to load nothing, e.g. for a card that's hidden.
// setData changes it in place after a local edit, without loading again; reload() loads it again
// after a change saved elsewhere. Both stay the same function, so an effect can depend on them.
// A load started before an edit is dropped, or it would put back what the edit changed: reload()
// after the save to load it again.
// `name` keeps the answer (above). It names everything the answer depends on apart from the token,
// e.g. `day-${date}`: the token changes every hour, the member only on log out
export default function useLoad(load, deps, name) {
  const [data, setShown] = useState(() => kept.get(name));
  const [error, setError] = useState('');
  const [version, setVersion] = useState(0);
  // Edits so far to each name's answer, to tell a load started before one
  const [edits] = useState(() => new Map());
  // The name whose answer `data` is: a new name (another day) shows the last one until its own arrives
  const showing = useRef(name);
  const reload = useCallback(() => setVersion((v) => v + 1), []);
  useEffect(() => () => setFailed(reload, false), [reload]);
  useEffect(() => {
    const loading = load();
    if (!loading) return setFailed(reload, false);
    let stale = false;
    const editsAtStart = edits.get(name);
    loading.then(
      (answer) => {
        if (!stale) setFailed(reload, false);
        if (stale || edits.get(name) !== editsAtStart) return;
        if (name) kept.set(name, answer);
        showing.current = name;
        setShown(answer);
        setError('');
      },
      (err) => {
        if (stale) return;
        setError(err.message);
        setFailed(reload, unanswered(err));
      },
    );
    return () => {
      stale = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- each caller's deps are checked instead (additionalHooks in eslint.config.js)
  }, [...deps, name, version]);
  // Kept too, so the screen opened again shows the edit. Always this name's answer: one from a day
  // since left (a failed delete putting a food back) changes that day's kept copy, not the day showing
  const setData = useCallback(
    (next) => {
      const edit = (old) => (typeof next === 'function' ? next(old) : next);
      if (showing.current !== name) {
        if (kept.has(name)) kept.set(name, edit(kept.get(name)));
        return;
      }
      edits.set(name, (edits.get(name) ?? 0) + 1);
      setShown((old) => {
        const now = edit(old);
        if (name) kept.set(name, now);
        return now;
      });
    },
    [name, edits],
  );
  return { data, error, setData, reload };
}
