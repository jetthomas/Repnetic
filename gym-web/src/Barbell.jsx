import { num, t } from './text';

// How a plate is drawn, by weight: [width, height, colour] in px, heaviest first, in the colours of a
// competition set. The light ones are too thin for their number
const LOOK = {
  kg: {
    25: [34, 132, 'red'],
    20: [31, 132, 'blue'],
    15: [27, 116, 'yellow'],
    10: [23, 98, 'green'],
    5: [20, 74, 'white'],
    2.5: [12, 56, ''],
    1.25: [10, 44, ''],
  },
  lb: {
    45: [34, 132, 'blue'],
    35: [30, 116, 'yellow'],
    25: [27, 98, 'green'],
    10: [22, 74, 'white'],
    5: [12, 56, ''],
    2.5: [10, 44, ''],
  },
};

// One end of a loaded bar; `both`: the other end too, where the screen is wide enough for it. `side` is
// the plates on an end, heaviest first (plates.js). Hidden from screen readers: the line under it says
// the same. `onTake(i)` makes each plate a button that takes it off, wide enough to tap
export default function Barbell({ side, unit, both = false, onTake }) {
  const end = (
    <>
      <span className="barbell-collar" />
      {side.map((p, i) => {
        const [width, height, colour] = LOOK[unit][p];
        if (onTake)
          return (
            <button
              key={i}
              type="button"
              className={`barbell-plate ${colour}`}
              style={{ width: Math.max(width, 32), height }}
              aria-label={t('plateSheet.takeOff', { plate: num(p), unit })}
              onClick={(e) => {
                // The last one's button goes with it: the focus moves to the plate beside it
                if (i === side.length - 1) e.currentTarget.previousElementSibling.focus();
                onTake(i);
              }}
            >
              {num(p)}
            </button>
          );
        return (
          <span key={i} className={`barbell-plate ${colour}`} style={{ width, height }}>
            {width >= 20 && num(p)}
          </span>
        );
      })}
      <span className="barbell-end" />
    </>
  );
  return (
    <div className="barbell" aria-hidden={!onTake}>
      {both && <span className="barbell-left">{end}</span>}
      <span className="barbell-bar" />
      {both ? <span className="barbell-right">{end}</span> : end}
    </div>
  );
}
