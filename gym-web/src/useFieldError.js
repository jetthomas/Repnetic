import { useEffect, useLayoutEffect, useRef, useState } from 'react';

// One polite live region for every box: an error is read out a moment after it shows
let announcer = null;
function announce(text) {
  if (!announcer) {
    announcer = document.createElement('div');
    announcer.className = 'visually-hidden';
    announcer.setAttribute('aria-live', 'polite');
    document.body.append(announcer);
  }
  announcer.textContent = '';
  setTimeout(() => (announcer.textContent = text), 500);
}

// When a box's error shows, as the member types (Field.jsx, and a set's boxes in its table).
// `error` ('' = fine) is the box's validity, so a form's Save stops on a wrong box and the browser
// moves to it. An error more typing could fix (`wait`: a number on its way up, 180 cm is "1" first;
// a blank box) shows once typing pauses for a second; one it can't (too big) shows at once. Leaving
// the box, or trying to save, shows any error. Returns whether it shows, and the props for the
// <input>; the caller shows the error in the element with id `errorId`
export default function useFieldError({ error = '', wait = true, errorId, describedBy, onChange }) {
  const ref = useRef(null);
  const timer = useRef(null);
  const [touched, setTouched] = useState(false); // typed in, or Save was tried
  const [typing, setTyping] = useState(false); // a key in the last second
  // No box while it isn't shown (a routine's RIR with Show RIR off)
  useLayoutEffect(() => ref.current?.setCustomValidity(error), [error]);
  useEffect(() => () => clearTimeout(timer.current), []);
  const shown = touched && error !== '' && !(wait && typing);
  useEffect(() => {
    if (!shown) return;
    const box = ref.current;
    announce(`${box.labels[0]?.textContent ?? box.getAttribute('aria-label')}: ${error}`);
  }, [shown, error]);
  const stopTyping = () => {
    clearTimeout(timer.current);
    setTyping(false);
  };
  return {
    shown,
    props: {
      ref,
      // "false" until the error shows: a box made invalid in code reads as invalid from the start
      'aria-invalid': shown,
      'aria-describedby': [describedBy, shown && errorId].filter(Boolean).join(' ') || undefined,
      onChange: (e) => {
        setTouched(true);
        setTyping(true);
        clearTimeout(timer.current);
        timer.current = setTimeout(() => setTyping(false), 1000);
        onChange?.(e);
      },
      onBlur: stopTyping,
      // Save was tried with this box wrong
      onInvalid: () => {
        setTouched(true);
        stopTyping();
      },
    },
  };
}
