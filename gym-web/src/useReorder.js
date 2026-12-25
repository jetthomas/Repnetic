import { useLayoutEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { rubberband } from './sheetSwipe';
import { groupsOf, supersetIds } from './supersets';

// Dragging the exercises of a routine, or of a workout in progress, into another order by the handle
// beside each name (DragHandle.jsx). Held, the rows close up to their names around the finger, and the
// others part where it will land. A superset moves as one, so a drag never splits one up or joins two

const ROW = 48; // px a row takes closed up to its name (index.css, .lifted)
const EDGE = 120; // px from the top or bottom of the screen where holding a row scrolls the page

// The exercises' rows in the list: what has a handle in it
const rowsOf = (list) => [...list.children].filter((row) => row.querySelector('.grip'));

// The middle of a row's handle, level with its name whether the row is open or closed up
function middle(row) {
  const { top, height } = row.querySelector('.grip').getBoundingClientRect();
  return top + height / 2;
}

// Runs `change`, then slides each row from where its name was to where it is now. With `transform`,
// as the gap opening under a drag uses `translate`: the two add up
function slide(list, change) {
  const places = () => rowsOf(list).map((row) => [row, middle(row)]);
  const before = new Map(places());
  const still = !list.animate || matchMedia('(prefers-reduced-motion: reduce)').matches;
  // Moved again while still sliding: on from where it is
  if (!still) for (const row of before.keys()) row.getAnimations().forEach((a) => a.cancel());
  change();
  if (still) return;
  for (const [row, now] of places()) {
    const from = before.get(row) - now;
    if (Math.abs(from) > 0.5)
      row.animate(
        { transform: [`translateY(${from}px)`, 'none'] },
        { duration: 200, easing: 'cubic-bezier(0.23, 1, 0.32, 1)' }, // --ease-out
      );
  }
}

// `ref` goes on the element round the rows, with the class `lifted` while one is (`lifted`) and `style`;
// `pickUp(i)` is the onPointerDown of row i's handle, `held(i)` whether it's in the hand, and `tied(i)`
// whether it's in a superset. `change(next, item)` gets the new order and the exercise that moved.
// `slideTo(run)` slides the rows for any other move
export default function useReorder(items, change) {
  const ref = useRef(null);
  const drag = useRef(null);
  const [lifted, setLifted] = useState(null);
  const ids = supersetIds(items);
  // The exercises as they are now: a set ticked on another device mid-drag is kept on the drop
  const latest = useRef(items);
  useLayoutEffect(() => {
    latest.current = items;
  });
  // An exercise added or removed under the finger, or the whole list gone: the drag ends, nothing moved
  const shape = ids.join();
  useLayoutEffect(
    () => () => {
      if (!drag.current) return;
      drag.current.stop.abort();
      drag.current = null;
      // None left when the last exercise went
      if (ref.current) for (const row of rowsOf(ref.current)) row.style.translate = '';
      setLifted(null);
    },
    [shape],
  );

  const pickUp = (i) => (e) => {
    // One finger, or the main mouse button
    if (e.button > 0 || drag.current) return;
    const groups = groupsOf(items);
    const from = groups.findIndex((g) => g.includes(items[i]));
    const [mine] = groups.splice(from, 1);
    const first = items.indexOf(mine[0]);
    const list = ref.current;
    const box = list.getBoundingClientRect();
    // The space above the closed-up rows, which leaves the held name where it was
    const pad = Math.max(0, middle(rowsOf(list)[i]) - box.top - (i + 0.5) * ROW);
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
    rowsOf(ref.current).forEach((row, k) => {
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
    const { i, at, from, stop } = drag.current;
    stop.abort();
    drag.current = null;
    const others = groupsOf(latest.current);
    const [mine] = others.splice(from, 1);
    const next = [...others.slice(0, at), mine, ...others.slice(at)].flat();
    const rows = rowsOf(ref.current);
    slide(ref.current, () => {
      const was = middle(rows[i]);
      flushSync(() => {
        setLifted(null);
        if (at !== from) change(next, latest.current[i]);
      });
      for (const row of rows) row.style.translate = '';
      window.scrollBy(0, middle(rows[i]) - was);
    });
  }

  return {
    ref,
    pickUp,
    lifted: !!lifted,
    held: (i) => !!lifted && i >= lifted.first && i < lifted.first + lifted.count,
    tied: (i) => ids.filter((id) => id === ids[i]).length > 1,
    style: lifted ? { height: lifted.height, paddingTop: lifted.pad } : undefined,
    slideTo: (run) => slide(ref.current, run),
  };
}
