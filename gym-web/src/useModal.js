import { useEffect, useLayoutEffect, useRef } from 'react';
import leave from './sheetLeave';
import swipeToClose from './sheetSwipe';
import { closingView } from './useBackView';
import { onTouch } from './usePhone';

// The sheets open now, the newest last, each with the history entry it opened on
const open = [];

// The back gesture (or button) closes the sheet on top as Escape does, and the page under it stays.
// Listening from the start: a window runs its listeners in the order they were added, capture or
// not, and the app's own (which change page) come later. Back has already left the page's history
// entry, so it goes back in. Not a Back the app made itself to close a view (useBackView.js)
window.addEventListener('popstate', (e) => {
  const top = open.at(-1);
  if (!top || closingView()) return;
  e.stopImmediatePropagation();
  window.history.pushState(top.here, '');
  top.dialog.dispatchEvent(new Event('cancel'));
});

// Opens a <dialog> as a modal when it mounts and closes it when it unmounts; put the ref on the <dialog>
export default function useModal() {
  const ref = useRef(null);
  // StrictMode runs effects twice in development, so don't reopen an open dialog
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog.open) {
      // The page behind steps back around the middle of the screen, wherever it's scrolled (index.css)
      const page = document.querySelector('.admin-content');
      page?.style.setProperty(
        '--recede-y',
        `${innerHeight / 2 - page.getBoundingClientRect().top}px`,
      );
      // On a touch screen, showModal would focus the first box and throw the keyboard up over a sheet
      // still rising; the dialog takes focus instead, and the keyboard waits for a tap on a box
      dialog.autofocus = onTouch();
      dialog.showModal();
      // On a phone, swiping it down closes it
      const stopSwipe = swipeToClose(dialog);
      // An iPhone's keyboard covers the page instead of shrinking it, and pans the screen to the box
      // being typed in: a sheet from the bottom edge would sit behind it. So while the keyboard is up
      // the sheet stands on top of it, as tall as the space left (index.css)
      const vv = window.visualViewport;
      const fit = () => {
        if (vv.height < innerHeight) {
          const covered = Math.max(0, innerHeight - vv.height - vv.offsetTop);
          dialog.style.setProperty('--keyboard', `${covered}px`);
          dialog.style.setProperty('--visible', `${vv.height}px`);
        } else {
          dialog.style.removeProperty('--keyboard');
          dialog.style.removeProperty('--visible');
        }
      };
      vv?.addEventListener('resize', fit);
      vv?.addEventListener('scroll', fit);
      // The keyboard may already be up when it opens
      if (vv) fit();
      // For Back (above)
      const entry = { dialog, here: window.history.state };
      open.push(entry);
      return () => {
        open.splice(open.indexOf(entry), 1);
        vv?.removeEventListener('resize', fit);
        vv?.removeEventListener('scroll', fit);
        stopSwipe();
        dialog.close();
      };
    }
  }, []);
  // A layout effect's cleanup is the last moment the dialog is still on the page to be measured
  useLayoutEffect(() => {
    const dialog = ref.current;
    return () => leave(dialog);
  }, []);
  return ref;
}

// Puts the cursor in `box` as a sheet opens, so the keyboard comes up with it (call it from the
// sheet's mount effect: that runs inside the tap, which an iPhone needs to raise the keyboard). On
// a phone the sheet is still rising from below the screen, and Safari scrolled it to find the box,
// which hid it; so no scroll for the focus, and once the sheet has risen and the keyboard is up,
// the sheet goes back to its top with the box in view. Returns the effect's cleanup
export function focusOnOpen(dialog, box) {
  if (!box) return;
  box.focus({ preventScroll: true });
  const show = () => {
    dialog.scrollTop = 0;
    box.scrollIntoView({ block: 'nearest' });
  };
  const vv = window.visualViewport;
  dialog.addEventListener('animationend', show, { once: true });
  vv?.addEventListener('resize', show, { once: true });
  return () => {
    dialog.removeEventListener('animationend', show);
    vv?.removeEventListener('resize', show);
  };
}

// Tapping outside the dialog closes it; closedby="any" does that natively, this onClick is for Safari, which lacks it
export const closeOnBackdrop = (onClose) => (e) => {
  if ('closedBy' in HTMLDialogElement.prototype || e.target !== e.currentTarget) return;
  const r = e.currentTarget.getBoundingClientRect();
  if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom)
    onClose();
};
