import { useEffect, useState } from 'react';
import { getMuscles } from './api';
import { Meter } from './CaloriesScreen';
import ErrorMsg from './ErrorMsg';
import { WEEKLY_TARGET, weeklySets } from './muscles';
import PlusLock from './PlusLock';

// Plus: working sets per muscle against WEEKLY_TARGET. The last 7 days rather than Monday to now,
// so on any day the numbers are a whole week's, not close to 0 every Monday
export default function WeeklySets({ token, plus }) {
  const [rows, setRows] = useState(null); // null = still loading
  const [error, setError] = useState('');

  useEffect(() => {
    if (!plus) return;
    getMuscles(token, 7)
      .then((list) => setRows(weeklySets(list)))
      .catch(() => setError("Couldn't load your sets. Check your signal and try again."));
  }, [token, plus]);

  return (
    <section className="card" aria-labelledby="weekly-title">
      <h2 id="weekly-title" className="card-title">
        Sets this week
      </h2>
      <p className="row-sub">
        Working sets per muscle in the last 7 days. {WEEKLY_TARGET.low} to {WEEKLY_TARGET.high} a
        week is where most lifters grow best.
      </p>
      {!plus && <PlusLock token={token} feature="Weekly sets against a target" />}
      <ErrorMsg>{error}</ErrorMsg>
      {plus && !rows && !error && <p className="msg">Loading…</p>}
      {rows && (
        <dl className="bar-list">
          {rows.map((r) => (
            <div key={r.muscle}>
              <dt>
                {r.muscle}
                <span className="bar-note">{r.note}</span>
              </dt>
              <dd>
                <Meter value={r.sets} max={WEEKLY_TARGET.high} />
              </dd>
              <dd>{r.sets}</dd>
            </div>
          ))}
        </dl>
      )}
    </section>
  );
}
