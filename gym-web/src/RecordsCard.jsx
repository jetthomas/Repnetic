import { useState } from 'react';
import { getProgress } from './api';
import ErrorMsg from './ErrorMsg';
import LiftChart from './LiftChart';
import LoadFailed from './LoadFailed';
import PlusLock from './PlusLock';
import Skeleton, { SkeletonLifts } from './Skeleton';
import { fromKg, weightUnit } from './units';
import useLoad from './useLoad';
import { dayMonth } from './week';
import { isBodyweight } from './workout';
import { t } from './text';

const FIRST = 3; // shown before Show all
const NEW_MS = 7 * 24 * 60 * 60 * 1000; // how long a beaten record says New

// Everyone's: the best on each exercise they've done, newest first, by the PR alert's rules (the
// server works them out). One opens to its heaviest set and, with Plus, its chart. `records`:
// ProgressPage's useLoad
export default function RecordsCard({ token, plus, records: { data, error, reload } }) {
  return (
    <section className="card records" aria-labelledby="records-title">
      <h2 id="records-title" className="card-title">
        {t('recordsCard.personalRecords')}
      </h2>
      {data ? (
        <Records records={data} token={token} plus={plus} />
      ) : error ? (
        <LoadFailed what={t('recordsCard.yourRecords')} onRetry={reload} />
      ) : (
        <>
          <p className="row-sub">{t('recordsCard.bestEstimatedOneRepMax')}</p>
          <SkeletonLifts />
        </>
      )}
    </section>
  );
}

function Records({ records, token, plus }) {
  const [all, setAll] = useState(false);
  const [open, setOpen] = useState(null); // the exercise opened
  const [now] = useState(Date.now);
  const unit = weightUnit();
  if (!records.length) return <p className="row-sub">{t('recordsCard.yourBestLiftOnEvery')}</p>;
  return (
    <>
      <p className="row-sub">{t('recordsCard.bestEstimatedOneRepMax')}</p>
      <ul className="lift-rows">
        {records.slice(0, all ? undefined : FIRST).map((r) => {
          const isOpen = open === r.exerciseId;
          const isNew = r.beatEarlier && now - new Date(r.at) < NEW_MS;
          return (
            <li key={r.exerciseId} className={isOpen ? 'open' : undefined}>
              <button
                type="button"
                aria-expanded={isOpen}
                onClick={() => setOpen(isOpen ? null : r.exerciseId)}
              >
                <span>
                  {r.name}
                  <span className={`row-sub ${isNew ? 'record-new' : ''}`}>
                    {isNew && t('recordsCard.new2')}
                    {dayMonth(r.at)}
                  </span>
                </span>
                <strong>
                  {r.reps
                    ? t('recordsCard.reps', { n: r.reps })
                    : `${Math.round(fromKg(r.est1rmKg, unit))} ${unit}`}
                </strong>
              </button>
              {isOpen && <Opened record={r} token={token} plus={plus} unit={unit} />}
            </li>
          );
        })}
      </ul>
      {records.length > FIRST && (
        <div className="card-actions">
          <button className="outline-btn" type="button" onClick={() => setAll(!all)}>
            {all ? t('recordsCard.showFewer') : t('recordsCard.showAll', { count: records.length })}
          </button>
        </div>
      )}
    </>
  );
}

function Opened({ record: { exerciseId, equipment, heaviest, reps }, token, plus, unit }) {
  const heavy = heaviest && (
    <p className="row-sub">
      {isBodyweight(equipment)
        ? t('recordsCard.heaviestSetOn', {
            weight: fromKg(heaviest.weightKg, unit),
            unit,
            reps: heaviest.reps,
            date: dayMonth(heaviest.at),
          })
        : t('recordsCard.heaviestSetOn2', {
            weight: fromKg(heaviest.weightKg, unit),
            unit,
            reps: heaviest.reps,
            date: dayMonth(heaviest.at),
          })}
    </p>
  );
  return (
    <div className="record-more drop-in">
      {plus === false ? (
        <>
          {heavy}
          <PlusLock token={token} feature={t('recordsCard.thisChart')} />
        </>
      ) : (
        <RecordChart token={token} exerciseId={exerciseId} byReps={reps != null} unit={unit}>
          {heavy}
        </RecordChart>
      )}
    </div>
  );
}

// Its best in each of the last 50 workouts with it: reps when that's what its record is
// (`byReps`), or else one-rep max. `children`: the heaviest set, under the chart
function RecordChart({ token, exerciseId, byReps, unit, children }) {
  const { data, error } = useLoad(
    () => getProgress(token, exerciseId),
    [token, exerciseId],
    `progress-${exerciseId}`,
  );
  if (!data)
    return (
      <>
        {error ? (
          <ErrorMsg>{t('recordsCard.couldntLoadThisChartCheck')}</ErrorMsg>
        ) : (
          <Skeleton lines={4} />
        )}
        {children}
      </>
    );
  const points = data
    .map((p) => ({ at: p.at, value: byReps ? p.reps : Math.round(fromKg(p.est1rmKg, unit)) }))
    // A workout with none of the kind drawn: every pull-up in it had weight added, say
    .filter((p) => p.value > 0)
    .map((p, i) => ({ ...p, i }));
  if (points.length < 3)
    return (
      <>
        {children}
        <p className="hint">{t('recordsCard.logItIn3Workouts')}</p>
      </>
    );
  const of = byReps ? t('recordsCard.repsUnit') : unit;
  return (
    <>
      <LiftChart points={points} length={points.length} />
      <div className="lift-axis" aria-hidden="true">
        <span>{dayMonth(points[0].at)}</span>
        <span>{dayMonth(points.at(-1).at)}</span>
      </div>
      {/* The line is a picture; a screen reader gets its numbers */}
      <p className="visually-hidden">
        {t('recordsCard.bestEachWorkout', {
          list: points.map((p) => `${dayMonth(p.at)}, ${p.value} ${of}`).join('; '),
        })}
      </p>
      {children}
    </>
  );
}
