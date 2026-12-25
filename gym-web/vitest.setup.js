import { cleanup, configure, getConfig } from '@testing-library/react';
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

// findBy… and waitFor answer the moment something shows, which on a busy machine (CI) is before React has
// run that page's effects: its Back listener, who's signed in, its loads. Let those finish first, as they
// have long before a person could tap. Kept from here: a test's fake timers may replace setImmediate
const nextTurn = globalThis.setImmediate;
const { asyncWrapper } = getConfig();
configure({
  asyncWrapper: (wait) =>
    asyncWrapper(async () => {
      const found = await wait();
      // The effects, a load's answer, the screen drawn with it, and that screen's effects: a turn each
      for (let turn = 0; turn < 5; turn++) await new Promise((done) => nextTurn(done));
      return found;
    }),
});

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
