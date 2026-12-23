import { useState } from 'react';
import ErrorMsg from './ErrorMsg';
import LiftChart from './LiftChart';
import PlusLock from './PlusLock';
import Skeleton from './Skeleton';
import { WEEKS, change, trends } from './lifts';
import { weightUnit } from './units';
import { dateText } from './week';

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
          <LiftChart points={points} length={WEEKS} at={at} onPick={setWeek} />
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
