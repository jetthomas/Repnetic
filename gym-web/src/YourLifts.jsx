import { useState } from 'react';
import LiftChart from './LiftChart';
import LoadFailed from './LoadFailed';
import PlusLock from './PlusLock';
import { SkeletonLifts } from './Skeleton';
import { WEEKS, change, trends } from './lifts';
import { weightUnit } from './units';
import { dayMonth } from './week';
import { t } from './text';
import rich from './rich';

const day = (monday) => dayMonth(`${monday}T12:00`);

// Plus: how strong the member is on the exercises they do most, week by week, on the Progress
// page. `insights`: ProgressPage's useLoad
export default function YourLifts({ token, plus, insights: { data, error, reload } }) {
  return (
    <section className="card lifts" aria-labelledby="lifts-title">
      <h2 id="lifts-title" className="card-title">
        {t('yourLifts.yourLifts')}
      </h2>
      {plus === false || data?.lifts === null ? (
        <>
          <p className="row-sub">{t('yourLifts.howStrongYouAreOn')}</p>
          <PlusLock token={token} feature={t('yourLifts.thisChart')} />
        </>
      ) : data ? (
        <Lifts data={data} />
      ) : error ? (
        <LoadFailed what={t('yourLifts.yourLifts2')} onRetry={reload} />
      ) : (
        <LiftsWaiting />
      )}
    </section>
  );
}

// The lifts' place held while they load: the same parts, the words and numbers on grey
function LiftsWaiting() {
  return (
    <>
      <p className="row-sub">{t('yourLifts.estimatedOneRepMaxOn')}</p>
      <div className="lifts-in">
        <div aria-hidden="true">
          <h3>
            <span className="skeleton-text">{t('skeleton.aNameHere')}</span>
          </h3>
          <p className="lift-now">
            <strong>
              <span className="skeleton-text">000 00</span>
            </strong>
          </p>
          <div className="lift-chart" />
          <div className="lift-axis">
            <span className="skeleton-text">00 000</span>
            <span className="skeleton-text">00 000</span>
          </div>
          <p className="lift-key">{t('yourLifts.yourBestInThese12')}</p>
        </div>
        <SkeletonLifts />
      </div>
    </>
  );
}

function Lifts({ data }) {
  const [picked, setPicked] = useState(0);
  const [week, setWeek] = useState(null); // the week tapped or under the mouse
  const unit = weightUnit();
  const lifts = trends(data.lifts, unit);
  if (!lifts.length) return <p className="row-sub">{t('yourLifts.logTheSameExerciseWith')}</p>;
  const shown = lifts[picked] ? picked : 0;
  const { name, points } = lifts[shown];
  const weeks = data.weeks.slice(-WEEKS).map((w) => day(w.week));
  const at = points.find((p) => p.i === week);
  return (
    <>
      <p className="row-sub">{t('yourLifts.estimatedOneRepMaxOn')}</p>
      <div className="lifts-in">
        <div>
          <h3>{name}</h3>
          <p className="lift-now">
            {at
              ? rich('yourLifts.weekOf', [<strong />], {
                  value: (at ?? points.at(-1)).value,
                  unit,
                  day: weeks[at.i],
                })
              : rich('yourLifts.inWeeks', [<strong />], {
                  value: (at ?? points.at(-1)).value,
                  unit,
                  change: change(points, unit),
                  weeks: WEEKS - points[0].i,
                })}
          </p>
          <LiftChart points={points} length={WEEKS} at={at} onPick={setWeek} />
          <div className="lift-axis" aria-hidden="true">
            <span>{weeks[0]}</span>
            <span>{weeks.at(-1)}</span>
          </div>
          <p className="lift-key">{t('yourLifts.yourBestInThese12')}</p>
          {/* The line is a picture; a screen reader gets its numbers */}
          <p className="visually-hidden">
            {t('yourLifts.bestEachWeek', {
              list: points.map((p) => `${weeks[p.i]}, ${p.value} ${unit}`).join('; '),
            })}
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
