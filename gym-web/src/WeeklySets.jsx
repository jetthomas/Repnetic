import { getMuscles } from './api';
import { Meter } from './CaloriesScreen';
import ErrorMsg from './ErrorMsg';
import { WEEKLY_TARGET, weeklySets } from './muscles';
import PlusLock from './PlusLock';
import Skeleton from './Skeleton';
import useLoad from './useLoad';

// Plus: working sets per muscle against WEEKLY_TARGET. The last 7 days rather than Monday to now,
// so on any day the numbers are a whole week's, not close to 0 every Monday
export default function WeeklySets({ token, plus }) {
  // rows: undefined = still loading
  const { data: rows, error } = useLoad(
    () => (plus ? getMuscles(token, 7).then(weeklySets) : null),
    [token, plus],
    'weekly-sets',
  );

  return (
    <section className="card" aria-labelledby="weekly-title">
      <h2 id="weekly-title" className="card-title">
        Sets this week
      </h2>
      <p className="row-sub">
        Working sets per muscle in the last 7 days. Between the dashed lines, {WEEKLY_TARGET.low} to{' '}
        {WEEKLY_TARGET.high} a week, is where most lifters grow best.
      </p>
      {plus === false && <PlusLock token={token} feature="Weekly sets against a target" />}
      <ErrorMsg>{error && "Couldn't load your sets. Check your signal and try again."}</ErrorMsg>
      {plus !== false && !rows && !error && <Skeleton lines={4} />}
      {rows && (
        <dl className="bar-list">
          {rows.map((r) => (
            <div key={r.muscle}>
              <dt>
                {r.muscle}
                {/* Green on target, red over it */}
                <span
                  className={`bar-note${r.sets > WEEKLY_TARGET.high ? ' over' : r.sets >= WEEKLY_TARGET.low ? ' on' : ''}`}
                >
                  {r.note}
                </span>
              </dt>
              {/* The bar runs to a quarter past the target, so between the dashed lines is 10 to 20 */}
              <dd className="target-band">
                <Meter value={r.sets} max={WEEKLY_TARGET.high * 1.25} />
              </dd>
              <dd>{r.sets}</dd>
            </div>
          ))}
        </dl>
      )}
    </section>
  );
}
