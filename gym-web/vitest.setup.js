import { cleanup } from '@testing-library/react';
import { afterEach, vi } from 'vitest';
import { forgetLoads } from './src/useLoad';

// What jsdom, the fake browser, leaves out and the app uses: sheets are <dialog>s opened with
// showModal (useModal.js), and SegmentedNav measures its tabs once fonts load and on resize
if (!HTMLDialogElement.prototype.showModal) {
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function () {
    this.open = false;
  };
}
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
};
// Never reports anything on screen: PrivacyGate.test.jsx brings the policy's end into view itself
globalThis.IntersectionObserver ??= class {
  observe() {}
  disconnect() {}
};
if (!document.fonts)
  Object.defineProperty(document, 'fonts', { value: { ready: Promise.resolve() } });

// Each test starts on an empty page with nothing saved on the "phone"
afterEach(() => {
  cleanup();
  localStorage.clear();
  sessionStorage.clear();
  // Screens reopen the view history names (useBackView.js): one a test opened mustn't open the next
  window.history.replaceState(null, '');
  forgetLoads();
  // A fake API's calls are counted per test; what it answers stays as the test file set it
  vi.clearAllMocks();
  vi.restoreAllMocks();
});
