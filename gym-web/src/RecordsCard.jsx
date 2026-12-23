import { useState } from 'react';
import { getProgress, getRecords } from './api';
import ErrorMsg from './ErrorMsg';
import LiftChart from './LiftChart';
import PlusLock from './PlusLock';
import Skeleton from './Skeleton';
import { fromKg, weightUnit } from './units';
import useLoad from './useLoad';
import { dateText } from './week';
import { isBodyweight } from './workout';

const FIRST = 3; // shown before Show all
const NEW_MS = 7 * 24 * 60 * 60 * 1000; // how long a beaten record says New

const day = (at) => dateText(at, { day: 'numeric', month: 'short' });

// Everyone's: the best on each exercise they've done, newest first, by the PR alert's rules (the
// server works them out). One opens to its heaviest set and, with Plus, its chart
export default function RecordsCard({ token, plus }) {
  const { data, error, reload } = useLoad(() => getRecords(token), [token], 'records');
  return (
    <section className="card records" aria-labelledby="records-title">
      <h2 id="records-title" className="card-title">
        Personal records
      </h2>
      {data ? (
        <Records records={data} token={token} plus={plus} />
      ) : error ? (
        <>
          <ErrorMsg>Couldn&apos;t load your records. Check your signal and try again.</ErrorMsg>
          <div className="card-actions">
            <button className="outline-btn" type="button" onClick={reload}>
              Try again
            </button>
          </div>
        </>
      ) : (
        <Skeleton lines={4} />
      )}
    </section>
  );
}

function Records({ records, token, plus }) {
  const [all, setAll] = useState(false);
  const [open, setOpen] = useState(null); // the exercise opened
  const [now] = useState(Date.now);
  const unit = weightUnit();
  if (!records.length)
    return (
      <p className="row-sub">
        Your best lift on every exercise shows here once you finish a workout.
      </p>
    );
  return (
    <>
      <p className="row-sub">Best estimated one-rep max, newest first.</p>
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
                    {isNew && 'New, '}
                    {day(r.at)}
                  </span>
                </span>
                <strong>
                  {r.reps
                    ? `${r.reps} ${r.reps === 1 ? 'rep' : 'reps'}`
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
            {all ? 'Show fewer' : `Show all ${records.length}`}
          </button>
        </div>
      )}
    </>
  );
}

function Opened({ record: { exerciseId, equipment, heaviest, reps }, token, plus, unit }) {
  const heavy = heaviest && (
    <p className="row-sub">
      Heaviest set {isBodyweight(equipment) && '+'}
      {fromKg(heaviest.weightKg, unit)} {unit} × {heaviest.reps} on {day(heaviest.at)}
    </p>
  );
  return (
    <div className="record-more drop-in">
      {plus === false ? (
        <>
          {heavy}
          <PlusLock token={token} feature="This chart" />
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
          <ErrorMsg>Couldn&apos;t load this chart. Check your signal and try again.</ErrorMsg>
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
        <p className="hint">Log it in 3 workouts to see its chart.</p>
      </>
    );
  const of = byReps ? 'reps' : unit;
  return (
    <>
      <LiftChart points={points} length={points.length} />
      <div className="lift-axis" aria-hidden="true">
        <span>{day(points[0].at)}</span>
        <span>{day(points.at(-1).at)}</span>
      </div>
      {/* The line is a picture; a screen reader gets its numbers */}
      <p className="visually-hidden">
        Best each workout: {points.map((p) => `${day(p.at)}, ${p.value} ${of}`).join('; ')}.
      </p>
      {children}
    </>
  );
}
