import { useEffect, useEffectEvent, useState } from 'react';
import { t } from './text';

const EVERY = 30; // seconds between tries

// "Trying again in 12 s", while something can't be reached: tries then, and at once when the browser
// says it's back online (weak signal never fires that, nor does a server coming back). It goes on for as
// long as it's on the page
export default function RetryIn({ onTry }) {
  const [left, setLeft] = useState(EVERY);
  const tryAgain = useEffectEvent(onTry);
  useEffect(() => {
    let seconds = EVERY;
    const show = (s) => {
      seconds = s;
      setLeft(s);
    };
    const now = () => {
      show(EVERY);
      tryAgain();
    };
    const timer = setInterval(() => (seconds > 1 ? show(seconds - 1) : now()), 1000);
    window.addEventListener('online', now);
    return () => {
      clearInterval(timer);
      window.removeEventListener('online', now);
    };
  }, []);
  return (
    // Off: a screen reader would read out every second
    <span className="retry-in" role="timer" aria-live="off">
      {t('retryIn.tryingAgainInS', { number: left })}
    </span>
  );
}
