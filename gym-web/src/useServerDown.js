import { useCallback, useEffect, useState } from 'react';
import { serverReady } from './api';

// Whether Repnetic's server is down, for Log in and Sign up: [down, check]. Asked as the form opens,
// then again by the notice (ServerDown.jsx) while it is, so that goes by itself. No signal isn't the server being down
// (an error with no status), and never changes the answer
export default function useServerDown() {
  const [down, setDown] = useState(false);
  const check = useCallback(
    () =>
      serverReady().then(
        () => setDown(false),
        (err) => err.status && setDown(err.status >= 500),
      ),
    [],
  );
  useEffect(() => {
    check();
  }, [check]);
  return [down, check];
}
