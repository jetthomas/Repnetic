import lastWeek from './lastWeek';
import { duration } from './week';

// The last 7 days at a glance, from the workouts History already loaded. A line, not three zeros,
// for a quiet week; "–" for time when none was recorded (workouts logged afterwards)
export default function RecapCard({ workouts }) {
  const week = lastWeek(workouts);
  return (
    <section className="card" aria-labelledby="recap-card-title">
      <h2 id="recap-card-title" className="section-title">
        Training, last 7 days
      </h2>
      {week.workouts === 0 ? (
        <p className="hint">No workouts in the last 7 days.</p>
      ) : (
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
    </section>
  );
}
