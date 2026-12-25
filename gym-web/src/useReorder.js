import { useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { rubberband } from './sheetSwipe';
import { groupsOf } from './supersets';

// Dragging a routine's exercises into another order by the handle beside each name. Held, the rows
// close up to their names around the finger, and the others part where it will land. A superset moves
// as one, so a drag never splits one up or joins two

const ROW = 48; // px a row takes closed up to its name (index.css, .lifted)
const EDGE = 120; // px from the top or bottom of the screen where holding a row scrolls the page

// Runs `change`, then slides each row from where its name was to where it is now. With `transform`,
// as the gap opening under a drag uses `translate`: the two add up
function slide(list, change) {
  const tops = () =>
    [...list.querySelectorAll('.routine-item')].map((row) => [
      row,
      row.firstElementChild.getBoundingClientRect().top,
    ]);
  const before = new Map(tops());
  const still = !list.animate || matchMedia('(prefers-reduced-motion: reduce)').matches;
  // Moved again while still sliding: on from where it is
  if (!still) for (const row of before.keys()) row.getAnimations().forEach((a) => a.cancel());
  change();
  if (still) return;
  for (const [row, top] of tops()) {
    const from = before.get(row) - top;
    if (Math.abs(from) > 0.5)
      row.animate(
        { transform: [`translateY(${from}px)`, 'none'] },
        { duration: 200, easing: 'cubic-bezier(0.23, 1, 0.32, 1)' }, // --ease-out
      );
  }
}

// `ref` goes on the element round the rows, with `className` and `style`; `pickUp(i)` is the
// onPointerDown of row i's handle, and `held(i)` whether it's in the hand. `change(next, item)` gets the
// new order and the exercise that moved. `slideTo(run)` slides the rows for any other move
export default function useReorder(items, change) {
  const ref = useRef(null);
  const drag = useRef(null);
  const [lifted, setLifted] = useState(null);
  useEffect(() => () => drag.current?.stop.abort(), []);

  const pickUp = (i) => (e) => {
    // One finger, or the main mouse button
    if (e.button > 0 || drag.current) return;
    const groups = groupsOf(items);
    const from = groups.findIndex((g) => g.includes(items[i]));
    const [mine] = groups.splice(from, 1);
    const first = items.indexOf(mine[0]);
    const list = ref.current;
    const rows = [...list.querySelectorAll('.routine-item')];
    const box = list.getBoundingClientRect();
    const name = rows[i].firstElementChild.getBoundingClientRect();
    // The space above the closed-up rows, which leaves the held name where it was
    const pad = Math.max(0, name.top + name.height / 2 - box.top - (i + 0.5) * ROW);
    slide(list, () =>
      flushSync(() => setLifted({ first, count: mine.length, pad, height: box.height })),
    );
    const stop = new AbortController();
    drag.current = {
      i,
      first,
      mine,
      others: groups,
      from,
      at: from,
      rows,
      pad,
      stop,
      y: e.clientY,
      grab: e.clientY - box.top - pad - first * ROW,
    };
    const on = (type, run) => document.addEventListener(type, run, { signal: stop.signal });
    // Not a second finger's
    const ours = (run) => (ev) => ev.pointerId === e.pointerId && run(ev);
    on(
      'pointermove',
      ours((ev) => {
        drag.current.y = ev.clientY;
        place();
      }),
    );
    on('pointerup', ours(drop));
    on('pointercancel', ours(drop));
    on('keydown', (ev) => {
      if (ev.key !== 'Escape') return;
      drag.current.at = from;
      drop();
    });
    let last = performance.now();
    const tick = (now) => {
      if (stop.signal.aborted) return;
      scroll((now - last) / 1000);
      last = now;
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  };

  // Where the closed-up rows start on the screen now
  const start = () => ref.current.getBoundingClientRect().top + drag.current.pad;

  // The held rows follow the finger, and the others make room at the nearest gap
  function place() {
    const d = drag.current;
    const count = d.mine.length;
    const want = d.y - d.grab - start();
    const end = (items.length - count) * ROW;
    const inside = Math.min(Math.max(want, 0), end);
    const y = inside + rubberband(want - inside, ROW);
    let gap = 0;
    let top = 0;
    d.at = 0;
    d.others.forEach((group, k) => {
      top += group.length * ROW;
      if (Math.abs(top - y) < Math.abs(gap - y)) [gap, d.at] = [top, k + 1];
    });
    d.rows.forEach((row, k) => {
      const mine = k >= d.first && k < d.first + count;
      const above = (k < d.first ? k : k - count) * ROW; // with the held rows out of the list
      const to = mine ? y + (k - d.first) * ROW : above < gap ? above : above + count * ROW;
      row.style.translate = `0 ${to - k * ROW}px`;
    });
  }

  // Held near the top or bottom of the screen, the page scrolls while there are rows that way: faster
  // the nearer the edge, up to 7 rows a second
  function scroll(seconds) {
    const { y } = drag.current;
    const top = start();
    const up = top < EDGE ? Math.min(y - EDGE, 0) : 0;
    const down =
      top + items.length * ROW > innerHeight - EDGE ? Math.max(y - innerHeight + EDGE, 0) : 0;
    if (!up && !down) return;
    window.scrollBy(0, (up + down) * 3 * seconds);
    place();
  }

  // Let go: it lands in the gap and the rows open again, the page scrolled so it stays under the finger
  function drop() {
    const { i, at, from, mine, others, rows, stop } = drag.current;
    stop.abort();
    drag.current = null;
    const next = [...others.slice(0, at), mine, ...others.slice(at)].flat();
    const name = rows[i].firstElementChild;
    slide(ref.current, () => {
      const was = name.getBoundingClientRect().top;
      flushSync(() => {
        setLifted(null);
        if (at !== from) change(next, items[i]);
      });
      for (const row of rows) row.style.translate = '';
      window.scrollBy(0, name.getBoundingClientRect().top - was);
    });
  }

  return {
    ref,
    pickUp,
    held: (i) => !!lifted && i >= lifted.first && i < lifted.first + lifted.count,
    className: `routine-rows${lifted ? ' lifted' : ''}`,
    style: lifted ? { height: lifted.height, paddingTop: lifted.pad } : undefined,
    slideTo: (run) => slide(ref.current, run),
  };
}
