import { useState } from 'react';
import { Meter } from './CaloriesScreen';
import ErrorMsg from './ErrorMsg';
import { Check } from './icons';
import { WEEKS, goodWeeks, patterns, thisWeek } from './insights';
import PlusLock from './PlusLock';
import Skeleton from './Skeleton';
import { weightUnit } from './units';

// Food next to strength, on the Progress page (insights.js). Anyone can count their weeks up to
// enough; the patterns are Plus, and the server leaves them out for everyone else. `insights`: its
// useLoad, shared with Your lifts (ProgressPage.jsx)
export default function InsightsCard({ token, insights: { data, error, reload } }) {
  return (
    <section className="card working" aria-labelledby="working-title">
      <h2 id="working-title" className="card-title">
        What&apos;s working
      </h2>
      {data ? (
        <Weeks data={data} token={token} />
      ) : error ? (
        <>
          <ErrorMsg>
            Couldn&apos;t load what&apos;s working. Check your signal and try again.
          </ErrorMsg>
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

function Weeks({ data, token }) {
  const [all, setAll] = useState(false);
  const good = goodWeeks(data.weeks);
  if (good < WEEKS)
    return (
      <>
        <p className="row-sub">
          Log food on 4 or more days and do a workout, for {WEEKS} weeks, to see how your food lines
          up with your lifts.
        </p>
        <p className="so-far">
          {good} of {WEEKS} weeks so far
        </p>
        <ol className="week-days six">
          {Array.from({ length: WEEKS }, (_, i) => (
            <li key={i} className={i < good ? 'done' : i === good ? 'today' : 'ahead'}>
              <span className="week-date">{i < good ? <Check size={16} /> : i + 1}</span>
              <span className="visually-hidden">
                {i < good ? 'done' : i === good ? 'this week' : 'to come'}
              </span>
            </li>
          ))}
        </ol>
        <p className="row-sub">{thisWeek(data.weeks)}</p>
      </>
    );
  if (!data.lifts)
    return (
      <>
        <p className="row-sub">
          You&apos;ve logged enough weeks to see how your food lines up with your lifts.
        </p>
        <PlusLock token={token} feature="What's working" />
      </>
    );
  const found = patterns(data, weightUnit());
  return (
    <>
      <p className="row-sub">
        Your food next to your training, from the {good} weeks you logged both.
      </p>
      {found.length ? (
        <>
          <div className="findings">
            {found.slice(0, all ? undefined : 1).map((f) => (
              <div className="finding" key={f.title}>
                <h3>{f.title}</h3>
                <p className="row-sub">{f.measure}</p>
                <dl className="bar-list">
                  {f.rows.map((r) => (
                    <div key={r.label}>
                      <dt>
                        {r.label}
                        <span className="bar-note">{r.weeks} weeks</span>
                      </dt>
                      <dd>
                        <Meter value={Math.max(0, r.value)} max={f.rows[0].value} />
                      </dd>
                      <dd>{r.text}</dd>
                    </div>
                  ))}
                </dl>
              </div>
            ))}
          </div>
          <p className="hint">
            These are patterns, not proof. Sleep, stress and your plan change your lifts too.
          </p>
          {found.length > 1 && (
            <div className="card-actions">
              <button
                className="outline-btn"
                type="button"
                aria-expanded={all}
                onClick={() => setAll(!all)}
              >
                {all ? 'Show less' : `Show all ${found.length}`}
              </button>
            </div>
          )}
        </>
      ) : (
        <>
          <p className="so-far">Nothing stands out yet</p>
          <p className="row-sub">
            Better lifts and more sets haven&apos;t lined up with your food so far. We look again
            every week.
          </p>
        </>
      )}
    </>
  );
}
