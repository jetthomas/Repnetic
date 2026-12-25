import { useEffect, useLayoutEffect, useRef } from 'react';
import Count from './Count';

// Puts the pill under the open button; glide = false jumps there without the transition.
// Returns whether a button is open, so the next move knows if there's somewhere to slide from
function place(nav, pill, glide) {
  const open = nav.querySelector('[aria-current="page"], [aria-pressed="true"]');
  pill.hidden = !open;
  if (!open) return false;
  pill.classList.toggle('instant', !glide);
  // Sub-pixel: offsetLeft/offsetWidth round to whole pixels, leaving the pill up to 1px off.
  // The computed width and the rect's centre both ignore a press's scale(0.97)
  const width = parseFloat(getComputedStyle(open).width);
  const box = open.getBoundingClientRect();
  const left =
    box.left + box.width / 2 - width / 2 - nav.getBoundingClientRect().left - nav.clientLeft;
  // Its two ends move apart, the front one first (index.css), so it needs to know which way it's going
  const from = parseFloat(pill.style.left);
  if (left !== from) pill.dataset.dir = left > from ? 'right' : 'left';
  pill.style.left = `${left}px`;
  pill.style.right = `${nav.clientWidth - left - width}px`;
  if (!glide) {
    pill.getBoundingClientRect(); // applies the new spot before the transition comes back
    pill.classList.remove('instant');
  }
  return true;
}

// A row of pill buttons with one white pill that slides behind the open one.
// items: [{ value, label, icon?, count? }], count = new messages behind it. It's navigation, so the open button is aria-current="page"; with
// `sections` (parts of one page, like Admin's) it's aria-pressed instead, as it opens no other page.
// A value that matches no item (a page with no tab) hides the pill. onHover(value): a mouse is over it
export default function SegmentedNav({
  label,
  items,
  value,
  onChange,
  onHover,
  sections = false,
  className = '',
}) {
  const nav = useRef(null);
  const pill = useRef(null);
  const shown = useRef(false);
  // The tab a press has opened already, so the click that follows doesn't open it twice
  const pressed = useRef(null);

  // Every render, because the buttons can change as well as the open one. Coming from nothing
  // open (first paint, or a page with no tab) it jumps; otherwise it slides
  useLayoutEffect(() => {
    shown.current = place(nav.current, pill.current, shown.current);
  });

  // A new bar size or the web font arriving moves the buttons: follow them without sliding
  useEffect(() => {
    const el = nav.current;
    // Kept like el: when the bar goes away React clears pill.current, and a last resize still arrives
    const p = pill.current;
    const jump = () => {
      shown.current = place(el, p, false);
    };
    const observer = new ResizeObserver(jump);
    observer.observe(el);
    let live = true;
    document.fonts.ready.then(() => live && jump());
    return () => {
      live = false;
      observer.disconnect();
    };
  }, []);

  return (
    <nav ref={nav} className={`seg-nav ${className}`} aria-label={label}>
      <span ref={pill} className="seg-nav-pill" aria-hidden="true" />
      {items.map((item) => (
        <button
          key={item.value}
          className="seg-nav-btn"
          type="button"
          aria-current={!sections && item.value === value ? 'page' : undefined}
          aria-pressed={sections ? item.value === value : undefined}
          // Opens on the press, not the lift, so the page starts sooner. The bar never scrolls, so a
          // press is never the start of a scroll. A click with no press (the keyboard, a screen
          // reader) still opens it
          onPointerDown={(e) => {
            if (e.button !== 0) return;
            pressed.current = item.value;
            onChange(item.value);
          }}
          onPointerCancel={() => (pressed.current = null)}
          // detail 0: the keyboard, which never presses. A press let go off its tab gets no click, so
          // without this its leftover would swallow the next Enter on that tab
          onClick={(e) => {
            if (e.detail === 0 || pressed.current !== item.value) onChange(item.value);
            pressed.current = null;
          }}
          onPointerEnter={(e) => e.pointerType === 'mouse' && onHover?.(item.value)}
        >
          {item.icon}
          <span>{item.label}</span>
          <Count n={item.count} />
        </button>
      ))}
    </nav>
  );
}
