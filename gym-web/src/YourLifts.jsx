import { useState } from 'react';
import ErrorMsg from './ErrorMsg';
import PlusLock from './PlusLock';
import Skeleton from './Skeleton';
import { WEEKS, change, trends } from './lifts';
import { weightUnit } from './units';
import { dateText } from './week';

// The chart's top and bottom are at least this far apart (kg or lb), so 1 kg up and down looks small
const MIN_RANGE = 10;

const day = (monday) => dateText(`${monday}T12:00`, { day: 'numeric', month: 'short' });

// Plus: how strong the member is on the exercises they do most, week by week, first on the Progress
// page. `insights`: ProgressPage's useLoad
export default function YourLifts({ token, plus, insights: { data, error, reload } }) {
  return (
    <section className="card lifts" aria-labelledby="lifts-title">
      <h2 id="lifts-title" className="card-title">
        Your lifts
      </h2>
      {plus === false || data?.lifts === null ? (
        <>
          <p className="row-sub">How strong you are on the exercises you do most, week by week.</p>
          <PlusLock token={token} feature="This chart" />
        </>
      ) : data ? (
        <Lifts data={data} />
      ) : error ? (
        <>
          <ErrorMsg>Couldn&apos;t load your lifts. Check your signal and try again.</ErrorMsg>
          <div className="card-actions">
            <button className="outline-btn" type="button" onClick={reload}>
              Try again
            </button>
          </div>
        </>
      ) : (
        <Skeleton lines={8} />
      )}
    </section>
  );
}

function Lifts({ data }) {
  const [picked, setPicked] = useState(0);
  const [week, setWeek] = useState(null); // the week tapped or under the mouse
  const unit = weightUnit();
  const lifts = trends(data.lifts, unit);
  if (!lifts.length)
    return (
      <p className="row-sub">
        Log the same exercise with a weight in 2 different weeks to see how strong you&apos;re
        getting.
      </p>
    );
  const shown = lifts[picked] ? picked : 0;
  const { name, points } = lifts[shown];
  const weeks = data.weeks.slice(-WEEKS).map((w) => day(w.week));
  const at = points.find((p) => p.i === week);
  return (
    <>
      <p className="row-sub">Estimated one-rep max on the exercises you do most.</p>
      <div className="lifts-in">
        <div>
          <h3>{name}</h3>
          <p className="lift-now">
            <strong>
              {(at ?? points.at(-1)).value} {unit}
            </strong>{' '}
            {at
              ? `Week of ${weeks[at.i]}`
              : `${change(points, unit)} in ${WEEKS - points[0].i} weeks`}
          </p>
          <LiftChart points={points} at={at} onWeek={setWeek} />
          <div className="lift-axis" aria-hidden="true">
            <span>{weeks[0]}</span>
            <span>{weeks.at(-1)}</span>
          </div>
          <p className="lift-key">Your best in these 12 weeks</p>
          {/* The line is a picture; a screen reader gets its numbers */}
          <p className="visually-hidden">
            Best each week: {points.map((p) => `${weeks[p.i]}, ${p.value} ${unit}`).join('; ')}.
          </p>
        </div>
        <ul className="lift-rows">
          {lifts.map((lift, i) => (
            <li key={i}>
              <button
                type="button"
                aria-pressed={i === shown}
                onClick={() => {
                  setPicked(i);
                  setWeek(null);
                }}
              >
                <span>
                  {lift.name}
                  <span className="row-sub">{change(lift.points, unit)}</span>
                </span>
                <strong>
                  {lift.points.at(-1).value} {unit}
                </strong>
              </button>
            </li>
          ))}
        </ul>
      </div>
    </>
  );
}

// Drawn 100 by 100 and stretched to the card, so its lines and dots keep their thickness (index.css).
// A dot is a line of no length with round ends, which stays round when stretched
function LiftChart({ points, at, onWeek }) {
  const best = Math.max(...points.map((p) => p.value));
  const low = Math.min(best - MIN_RANGE, ...points.map((p) => p.value));
  const x = (i) => 2 + (i * 96) / (WEEKS - 1);
  const y = (value) => 6 + ((best - value) * 88) / (best - low);
  const dot = (p) => `M${x(p.i)} ${y(p.value)}h0.01`;
  // The week with a value nearest to a tap or the mouse
  const nearest = (e) => {
    const box = e.currentTarget.getBoundingClientRect();
    const px = ((e.clientX - box.left) / box.width) * 100;
    return points.reduce((a, b) => (Math.abs(x(b.i) - px) < Math.abs(x(a.i) - px) ? b : a)).i;
  };
  const mouse = (e) => e.pointerType === 'mouse';
  return (
    <svg
      className="lift-chart"
      viewBox="0 0 100 100"
      preserveAspectRatio="none"
      aria-hidden="true"
      onPointerMove={(e) => mouse(e) && onWeek(nearest(e))}
      onPointerLeave={(e) => mouse(e) && onWeek(null)}
      // A second tap on the same week puts it back. Scrolling past ends in a cancel, not an up
      onPointerUp={(e) => {
        if (mouse(e)) return;
        const i = nearest(e);
        onWeek(i === at?.i ? null : i);
      }}
    >
      <path className="lift-grid" d="M0 6H100M0 94H100" />
      <path
        className="lift-line"
        d={`M${points.map((p) => `${x(p.i)} ${y(p.value)}`).join('L')}`}
      />
      <Dot d={dot(points.find((p) => p.value === best))} className="best" />
      {at && <Dot d={dot(at)} />}
    </svg>
  );
}

// With a ring of the card's colour, so it stands clear of the line
const Dot = ({ d, className = '' }) => (
  <>
    <path className="lift-ring" d={d} />
    <path className={`lift-dot ${className}`} d={d} />
  </>
);
