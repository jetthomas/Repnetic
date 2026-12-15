import { useEffect, useRef } from 'react';
import swipeToClose from './sheetSwipe';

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
      dialog.showModal();
      // On a phone, swiping it down closes it
      const stopSwipe = swipeToClose(dialog);
      return () => {
        stopSwipe();
        dialog.close();
      };
    }
  }, []);
  return ref;
}

// Tapping outside the dialog closes it; closedby="any" does that natively, this onClick is for Safari, which lacks it
export const closeOnBackdrop = (onClose) => (e) => {
  if ('closedBy' in HTMLDialogElement.prototype || e.target !== e.currentTarget) return;
  const r = e.currentTarget.getBoundingClientRect();
  if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom)
    onClose();
};
