import { useRef } from 'react';
import useBackView from './useBackView';

// A form in steps, 1 first: each is a step in the browser's history, so the phone's Back returns to the
// one before. After a reload the answers are gone, so it starts at 1 again
export default function useSteps(key) {
  const started = useRef(false);
  const [step, open] = useBackView(key, 1, () => started.current);
  const goTo = (n) => {
    started.current = true;
    open(n);
  };
  return { step, goTo, back: () => window.history.back() };
}
