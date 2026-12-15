import { useSyncExternalStore } from 'react';

// 'light' or 'dark' once the member picks one on this device; until then, the phone's setting
const phoneLight = window.matchMedia?.('(prefers-color-scheme: light)');
const theme = () => localStorage.getItem('theme') ?? (phoneLight?.matches ? 'light' : 'dark');

const apply = () => {
  const t = theme();
  document.documentElement.dataset.theme = t;
  // The phone's status bar and browser chrome around the page
  document
    .querySelector('meta[name="theme-color"]')
    ?.setAttribute('content', t === 'light' ? '#f4f4f1' : '#000000');
  window.dispatchEvent(new Event('theme'));
};

let wiping = false;

// The new theme opens out from a line down the middle of the screen, over the old one. Straight
// there with reduced motion, or in a browser without view transitions (iPhones before iOS 18)
export const setTheme = (t) => {
  // One switch at a time: taps during the wipe are ignored, so fast tapping can't flip it back and forth
  if (wiping) return;
  localStorage.setItem('theme', t);
  if (!document.startViewTransition || matchMedia('(prefers-reduced-motion: reduce)').matches) {
    return apply();
  }
  // The wipe's snapshots leave out the bars' blur, so the page showed through them: solid until it ends
  const root = document.documentElement;
  root.classList.add('theme-wipe');
  wiping = true;
  const wipe = document.startViewTransition(apply);
  wipe.finished.finally(() => {
    wiping = false;
    root.classList.remove('theme-wipe');
  });
  wipe.ready
    .then(() =>
      document.documentElement.animate(
        { clipPath: ['inset(0 50% 0 50%)', 'inset(0 0 0 0)'] },
        {
          duration: 700,
          easing: 'cubic-bezier(0.645, 0.045, 0.355, 1)', // --ease-in-out
          pseudoElement: '::view-transition-new(root)',
        },
      ),
    )
    // The browser skipped the wipe (the tab was hidden, say); the theme still changes
    .catch(() => {});
};

const onThemeChange = (onChange) => {
  window.addEventListener('theme', onChange);
  return () => window.removeEventListener('theme', onChange);
};
export const useTheme = () => useSyncExternalStore(onThemeChange, theme);

phoneLight?.addEventListener('change', apply);
// Picked, or storage cleared (key null), in another tab
window.addEventListener('storage', (e) => (e.key === 'theme' || e.key === null) && apply());
apply();
