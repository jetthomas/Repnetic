import { afterEach, expect, test, vi } from 'vitest';
import swipeToClose, { project, rubberband } from './sheetSwipe';
import { PHONE } from './usePhone';

// A phone with reduced motion: no springs to wait for, the sheet lands at once. motion: the springs run
function sheet({ phone = true, scrolled = 0, motion = false } = {}) {
  vi.stubGlobal('matchMedia', (q) => ({
    matches: q === PHONE ? phone : !motion && q.includes('reduce'),
  }));
  const dialog = document.createElement('dialog');
  dialog.setAttribute('open', '');
  dialog.innerHTML = '<p>Body</p>';
  Object.defineProperty(dialog, 'offsetHeight', { value: 400 });
  Object.defineProperty(dialog, 'scrollTop', { value: scrolled });
  dialog.getAnimations = () => [];
  document.body.append(dialog);
  const cancelled = vi.fn();
  dialog.addEventListener('cancel', cancelled);
  const stop = swipeToClose(dialog);
  // Each touch `gap` ms after the last: the release speed comes from their times, so a test
  // mustn't depend on how fast it runs
  let clock = 0;
  const touch = (type, x, y, gap = 250) => {
    const e = new Event(type, { bubbles: true, cancelable: true });
    Object.defineProperty(e, 'timeStamp', { value: (clock += gap) });
    Object.defineProperty(e, 'touches', {
      value: type === 'touchend' ? [] : [{ clientX: x, clientY: y }],
    });
    dialog.querySelector('p').dispatchEvent(e);
    return e;
  };
  return { dialog, cancelled, touch, stop };
}

afterEach(() => {
  document.body.innerHTML = '';
  vi.unstubAllGlobals();
});

test('pulled down past halfway, the pop-up closes the way Escape does', () => {
  const { dialog, cancelled, touch } = sheet();
  touch('touchstart', 100, 100);
  touch('touchmove', 100, 115);
  const move = touch('touchmove', 100, 400);
  expect(move.defaultPrevented, 'the page doesn’t scroll under the finger').toBe(true);
  // 1:1 from where the pull began, 15px in: no jump as it starts
  expect(dialog.style.translate, 'it follows the finger').toBe('0px 285px');
  touch('touchend');
  expect(cancelled).toHaveBeenCalledTimes(1);
});

// The page behind stays dimmed until the pop-up closes, so it closes the moment the sheet is out of
// sight, not after the spring's slow last stretch below the screen (a third of a second, on an iPhone)
test('swiped away, it closes as soon as the sheet is off the screen', () => {
  const frames = [];
  vi.stubGlobal('requestAnimationFrame', (step) => frames.push(step));
  vi.stubGlobal('cancelAnimationFrame', () => {});
  vi.spyOn(performance, 'now').mockReturnValue(0);
  const { dialog, cancelled, touch } = sheet({ motion: true });
  touch('touchstart', 100, 100);
  touch('touchmove', 100, 115);
  touch('touchmove', 100, 400);
  touch('touchend');
  const seen = [];
  for (let now = 16; frames.length && !cancelled.mock.calls.length; now += 16) {
    frames.shift()(now);
    seen.push(parseFloat(dialog.style.translate.split(' ')[1]));
  }
  expect(cancelled).toHaveBeenCalledTimes(1);
  // offsetHeight is 400: the frame before was still partly on screen, this one is past it
  expect(seen.at(-2)).toBeLessThan(400);
  expect(seen.at(-1)).toBeGreaterThanOrEqual(400);
});

// The dim lifts and the page comes forward with the finger, so nothing is left to catch up at the end
test('the page behind comes back as the sheet is pulled, and is clear once it closes', () => {
  vi.stubGlobal('requestAnimationFrame', (step) => step(0));
  const root = document.documentElement.style;
  const { dialog, touch } = sheet();
  dialog.addEventListener('cancel', () => dialog.removeAttribute('open'));
  touch('touchstart', 100, 100);
  touch('touchmove', 100, 115);
  touch('touchmove', 100, 315);
  expect(root.getPropertyValue('--sheet-pull'), 'halfway down the 400px sheet').toBe('0.5');
  touch('touchmove', 100, 400);
  touch('touchend');
  expect(root.getPropertyValue('--sheet-pull'), 'the next pop-up starts dimmed').toBe('');
});

test('a short, slow pull lets go back into place and stays open', () => {
  const { dialog, cancelled, touch } = sheet();
  touch('touchstart', 100, 100);
  touch('touchmove', 100, 115);
  touch('touchmove', 100, 160);
  expect(dialog.style.translate).toBe('0px 45px');
  touch('touchend');
  expect(dialog.style.translate).toBe('');
  expect(cancelled).not.toHaveBeenCalled();
});

test('a quick flick closes it, even from a short pull', () => {
  const { cancelled, touch } = sheet();
  touch('touchstart', 100, 100);
  touch('touchmove', 100, 115, 16);
  touch('touchmove', 100, 160, 16);
  touch('touchend', 0, 0, 16);
  expect(cancelled).toHaveBeenCalledTimes(1);
});

test('a taller pop-up scrolled down scrolls back up first, then can be pulled', () => {
  const { dialog, touch } = sheet({ scrolled: 50 });
  touch('touchstart', 100, 100);
  const move = touch('touchmove', 100, 300);
  expect(move.defaultPrevented).toBe(false);
  expect(dialog.style.translate).toBe('');
});

// A chat's list (Chat.jsx) runs up from the bottom: its scrollTop is 0 at the newest message, and
// goes negative on the way to the oldest
test('a chat is pulled only from its oldest message; until then a pull scrolls up to it', () => {
  for (const [scrollTop, pulls] of [
    [0, false],
    [-500, false],
    [-600, true],
  ]) {
    const { dialog, touch } = sheet();
    const list = dialog.querySelector('p');
    list.style.cssText = 'display: flex; flex-direction: column-reverse';
    for (const [name, value] of Object.entries({ scrollHeight: 900, clientHeight: 300, scrollTop }))
      Object.defineProperty(list, name, { value });
    touch('touchstart', 100, 100);
    touch('touchmove', 100, 115);
    touch('touchmove', 100, 160);
    expect(!!dialog.style.translate, `at ${scrollTop}`).toBe(pulls);
  }
});

test('a sideways move (a slider, a picker) is left alone', () => {
  const { dialog, touch } = sheet();
  touch('touchstart', 100, 100);
  touch('touchmove', 140, 112);
  touch('touchmove', 200, 300);
  expect(dialog.style.translate).toBe('');
});

test('on a wider screen a pop-up stays in the middle and can’t be pulled', () => {
  const { dialog, touch } = sheet({ phone: false });
  touch('touchstart', 100, 100);
  touch('touchmove', 100, 400);
  expect(dialog.style.translate).toBe('');
});

test('a throw carries on as scrolling does, and the top gives less the further it goes', () => {
  expect(project(1000)).toBeCloseTo(499);
  expect(project(0)).toBe(0);
  expect(rubberband(-100, 400)).toBeGreaterThan(-100);
  expect(rubberband(-200, 400) - rubberband(-100, 400)).toBeGreaterThan(-100);
  expect(Math.abs(rubberband(-1000, 400))).toBeLessThan(Math.abs(rubberband(-100, 400)) * 10);
});

test('with the keyboard up, a pull scrolls the sheet instead of moving it', () => {
  vi.stubGlobal('visualViewport', { height: innerHeight - 300 });
  const { dialog, cancelled, touch } = sheet();
  touch('touchstart', 100, 100);
  const move = touch('touchmove', 100, 400);
  expect(move.defaultPrevented).toBe(false);
  touch('touchend');
  expect(dialog.style.translate).toBe('');
  expect(cancelled).not.toHaveBeenCalled();
});
