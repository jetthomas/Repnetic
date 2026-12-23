import { useRef } from 'react';
import useBackView from './useBackView';

// A form in steps, 1 first: each is a step in the browser's history, so the phone's Back returns to the
// one before. After a reload the answers are gone, so it starts at 1 again.
// `opened`: how many steps were opened to get to this one, as goTo can skip some
const FIRST = { step: 1, opened: 0 };
export default function useSteps(key) {
  const started = useRef(false);
  const [{ step, opened }, open] = useBackView(key, FIRST, () => started.current);
  const goTo = (n) => {
    started.current = true;
    open({ step: n, opened: opened + 1 });
  };
  // Off the steps' place in history once they're done, so Back doesn't go through them again
  const leaveSteps = () => opened > 0 && window.history.go(-opened);
  return { step, goTo, back: () => window.history.back(), leaveSteps };
}
