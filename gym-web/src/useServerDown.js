import { useCallback, useEffect, useState } from 'react';
import { timeApi } from './api';

// Whether Repnetic's server is down, for Log in and Sign up: [down, check]. Asked as the form opens,
// then every 30 s while it is, so the notice goes by itself. No signal isn't the server being down
// (an error with no status), and never changes the answer
export default function useServerDown() {
  const [down, setDown] = useState(false);
  const check = useCallback(
    () =>
      timeApi().then(
        () => setDown(false),
        (err) => err.status && setDown(err.status >= 500),
      ),
    [],
  );
  useEffect(() => {
    check();
  }, [check]);
  useEffect(() => {
    if (!down) return;
    const timer = setInterval(check, 30_000);
    return () => clearInterval(timer);
  }, [down, check]);
  return [down, check];
}
