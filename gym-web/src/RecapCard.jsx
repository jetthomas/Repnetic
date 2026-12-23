import { getInsights, getMuscles, getRecords } from './api';
import lastWeek from './lastWeek';
import { Body } from './musclemap';
import { shade } from './muscles';
import useLoad, { prefetch } from './useLoad';
import { duration } from './week';

// The last 7 days at a glance: the muscles trained on a body map, then how much. The figures come from
// the workouts History already loaded. A line, not three zeros, for a quiet week; "–" for time when
// none was recorded (workouts logged afterwards). The Progress page has every muscle's number
export default function RecapCard({ token, plus, workouts, onOpenProgress }) {
  const week = lastWeek(workouts);
  const quiet = week.workouts === 0;
  const {
    data: rows,
    error,
    reload,
  } = useLoad(() => (quiet ? null : getMuscles(token, 7)), [token, quiet], 'week-muscles');
  const trained = (rows ?? []).filter((r) => r.sets > 0).sort((a, b) => b.sets - a.sets);

  return (
    <section className="card recap" aria-labelledby="recap-card-title">
      <h2 id="recap-card-title" className="section-title">
        Last 7 days
      </h2>
      {quiet && <p className="hint">No workouts in the last 7 days.</p>}
      {!quiet && error && (
        <>
          <p className="hint">Your muscles couldn't load.</p>
          <button className="outline-btn" type="button" onClick={reload}>
            Try again
          </button>
        </>
      )}
      {!quiet && !error && (
        <>
          <p className="row-sub">The redder the muscle, the more sets.</p>
          {/* Drawn unshaded while the sets load, so nothing moves when they come */}
          <div className="recap-figure" aria-hidden="true">
            <Body shades={Object.fromEntries(trained.map((r) => [r.muscle, shade(r.sets)]))} />
          </div>
          {trained.length > 0 && (
            <p className="visually-hidden">
              Sets for each muscle: {trained.map((r) => `${r.muscle} ${r.sets}`).join(', ')}.
            </p>
          )}
        </>
      )}
      {!quiet && (
        <dl className="stat-grid stat-row">
          <div className="stat">
            <dt>Workouts</dt>
            <dd>{week.workouts}</dd>
          </div>
          <div className="stat">
            <dt>Sets</dt>
            <dd>{week.sets}</dd>
          </div>
          <div className="stat">
            <dt>Time</dt>
            <dd>{week.durationSec ? duration(week.durationSec) : '–'}</dd>
          </div>
        </dl>
      )}
      <button
        className="outline-btn wide"
        type="button"
        onClick={onOpenProgress}
        // A mouse resting on it: the page loads before the click (the names are ProgressPage.jsx's)
        onPointerEnter={(e) => {
          if (e.pointerType !== 'mouse') return;
          prefetch(`insights-${plus}`, () => getInsights(token));
          prefetch('records', () => getRecords(token));
        }}
      >
        See progress
      </button>
    </section>
  );
}
