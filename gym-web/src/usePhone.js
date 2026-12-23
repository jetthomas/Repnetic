import { useSyncExternalStore } from 'react';

// Fingers rather than a mouse: a phone or a tablet, whatever its width
export const onTouch = () => !!window.matchMedia?.('(pointer: coarse)').matches;

export const PHONE = '(max-width: 639px)';

// True on a phone-width screen, and changes as the window is resized
export default function usePhone() {
  return useSyncExternalStore(
    (changed) => {
      const query = window.matchMedia?.(PHONE);
      query?.addEventListener('change', changed);
      return () => query?.removeEventListener('change', changed);
    },
    () => !!window.matchMedia?.(PHONE).matches,
  );
}
