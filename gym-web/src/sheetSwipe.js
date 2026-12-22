import { PHONE } from './usePhone';

// On a phone a pop-up is a sheet at the bottom of the screen (index.css), and swiping it down closes
// it, as on an iPhone. It follows the finger 1:1, then either springs back or carries on down at the
// finger's speed and closes. Closing goes through the dialog's own onCancel, like Escape does

// How far a throw would carry the sheet on its own, as an iPhone's scrolling slows (Apple's formula)
export const project = (velocity, rate = 0.998) => ((velocity / 1000) * rate) / (1 - rate);

// Past the top the sheet follows less and less: there's nothing more up there, but it isn't stuck
export const rubberband = (over, size, c = 0.55) => (over * size * c) / (size + c * Math.abs(over));

const SLOP = 10; // px a finger moves before it counts as a swipe, not a tap

export default function swipeToClose(dialog) {
  let from = null; // where the touch started, and whether it may pull the sheet
  let pulling = false;
  let y = 0; // the sheet's offset now, px down
  let trail = []; // the last moves, for the finger's speed at release
  let frame = 0;

  const move = (to) => {
    y = to;
    dialog.style.translate = y ? `0 ${y}px` : '';
    // The page behind brightens and comes forward as the sheet goes (index.css), so it's already
    // back when the sheet closes
    const root = document.documentElement.style;
    if (y > 0) root.setProperty('--sheet-pull', Math.min(y / dialog.offsetHeight, 1));
    else root.removeProperty('--sheet-pull');
  };

  // A spring (Apple's sheet: damping 0.8, response 0.3 s) from where the sheet is, at `speed` px/s.
  // `done` runs once it reaches `to`, or going down, once it passes `until`
  function spring(to, speed, done, damping = 0.8, response = 0.3, until = to) {
    const stiffness = ((2 * Math.PI) / response) ** 2;
    const friction = (4 * Math.PI * damping) / response;
    let last = performance.now();
    const step = (now) => {
      const dt = Math.min((now - last) / 1000, 1 / 30);
      last = now;
      speed += (stiffness * (to - y) - friction * speed) * dt;
      move(y + speed * dt);
      const settled = Math.abs(to - y) < 0.5 && Math.abs(speed) < 5;
      if (settled || (to > 0 && y >= until)) {
        frame = 0;
        move(to > 0 ? y : 0);
        done?.();
      } else frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
  }

  function close() {
    const cancel = new Event('cancel', { cancelable: true });
    dialog.dispatchEvent(cancel);
    // Kept open (a save still running, say): back up into place
    requestAnimationFrame(() => {
      if (dialog.isConnected && dialog.open) spring(0, 0);
      else move(0);
    });
  }

  function start(e) {
    if (e.touches.length > 1 || !matchMedia(PHONE).matches) return;
    // Keyboard up (useModal.js): the sheet is short, so a drag scrolls what's in it instead
    if (window.visualViewport?.height < innerHeight) return;
    // Grabbed mid-flight (still opening, or springing): it carries on from where it is on screen
    cancelAnimationFrame(frame);
    for (const a of dialog.getAnimations()) {
      move(parseFloat(getComputedStyle(dialog).translate.split(' ')[1]) || 0);
      a.cancel();
    }
    // Anything scrolled inside the sheet scrolls back up first; only at its top does a pull move it.
    // A chat's list runs up from the bottom (column-reverse), where its scrollTop is 0
    let scrolled = false;
    for (let el = e.target; el && el !== dialog.parentNode; el = el.parentNode) {
      const above =
        getComputedStyle(el).flexDirection === 'column-reverse'
          ? el.scrollHeight - el.clientHeight - 1
          : 0;
      if (el.scrollTop + above > 0) scrolled = true;
    }
    const t = e.touches[0];
    from = { x: t.clientX, y: t.clientY - y, free: !scrolled || y > 0 };
    trail = [];
  }

  function drag(e) {
    if (!from) return;
    const t = e.touches[0];
    const dy = t.clientY - from.y;
    if (!pulling) {
      const down = dy - y > SLOP && dy - y > Math.abs(t.clientX - from.x);
      if (!from.free || !down) {
        // Sideways or up: a scroll or a slider, not a pull
        if (Math.abs(dy - y) > SLOP || Math.abs(t.clientX - from.x) > SLOP) from = null;
        return;
      }
      pulling = true;
      from.y = t.clientY - y; // from here on it moves with the finger, without a jump
    }
    e.preventDefault();
    const to = t.clientY - from.y;
    move(to >= 0 ? to : rubberband(to, dialog.offsetHeight));
    trail = [...trail.slice(-4), { y: t.clientY, at: e.timeStamp }];
  }

  function end() {
    from = null;
    if (!pulling) return;
    pulling = false;
    const [first, last] = [trail[0], trail.at(-1)];
    const speed =
      last && last.at > first.at ? ((last.y - first.y) / (last.at - first.at)) * 1000 : 0;
    const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const height = dialog.offsetHeight;
    if (y + project(speed) > height / 2) {
      if (reduce) close();
      // Off the bottom at the finger's speed, without a bounce. It closes once out of sight: the
      // spring's slow last stretch is below the screen, and the page waited dimmed through it
      else spring(height + 24, Math.max(speed, 0), close, 1, 0.3, height);
    } else if (reduce) move(0);
    else spring(0, speed);
  }

  dialog.addEventListener('touchstart', start, { passive: true });
  // Not passive: a pull stops the page scrolling
  dialog.addEventListener('touchmove', drag, { passive: false });
  dialog.addEventListener('touchend', end);
  dialog.addEventListener('touchcancel', end);
  return () => {
    cancelAnimationFrame(frame);
    document.documentElement.style.removeProperty('--sheet-pull');
    dialog.removeEventListener('touchstart', start);
    dialog.removeEventListener('touchmove', drag);
    dialog.removeEventListener('touchend', end);
    dialog.removeEventListener('touchcancel', end);
  };
}
