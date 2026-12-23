import { useEffect, useRef } from 'react';

// A ref whose `current` is true once the screen has been left: something still loading for it (a
// workout being laid out) is then dropped, or it would replace whatever was opened or started since
export default function useLeft() {
  const left = useRef(false);
  useEffect(() => {
    left.current = false; // StrictMode mounts twice
    return () => {
      left.current = true;
    };
  }, []);
  return left;
}
