import { useCallback, useEffect, useState } from 'react';

// Loads a screen's data: runs load() now, and again whenever deps change. An older, slower answer
// never replaces a newer one (a quick switch of day or range would otherwise show the wrong data).
// data is undefined until the first answer, and keeps the last good one if a reload fails.
// load() may return null to load nothing, e.g. for a card that's hidden.
// setData changes it in place after a local edit, without loading again; reload() loads it again
// after a change saved elsewhere. Both stay the same function, so an effect can depend on them
export default function useLoad(load, deps) {
  const [data, setData] = useState();
  const [error, setError] = useState('');
  const [version, setVersion] = useState(0);
  useEffect(() => {
    const loading = load();
    if (!loading) return;
    let stale = false;
    loading.then(
      (answer) => {
        if (stale) return;
        setData(answer);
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
  }, [...deps, version]);
  const reload = useCallback(() => setVersion((v) => v + 1), []);
  return { data, error, setData, reload };
}
