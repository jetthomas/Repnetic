import { forwardRef } from 'react';
import logo from './logo.svg';
import { typeName } from './setTypes';
import { fromKg } from './units';
import { dateText, duration } from './week';

// The picture that gets exported (see .share-card in index.css): the same classes as the workout
// page, so it looks like the app
const WorkoutShareCard = forwardRef(function WorkoutShareCard(
  { workout, unit, volume, appName = 'BarMetric' },
  ref,
) {
  // Warm-ups are left out, as they are in the volume
  const exercises = workout.exercises
    .map((e) => ({ ...e, sets: e.sets.filter((s) => s.type !== 'warmup') }))
    .filter((e) => e.sets.length > 0);

  const stats = [
    ['Duration', workout.durationSec ? duration(workout.durationSec) : '–'],
    ['Sets', workout.sets],
    ['Volume', `${Math.round(fromKg(volume, unit)).toLocaleString()} ${unit}`],
  ];

  return (
    <div ref={ref} className="share-card">
      <div className="page-head">
        <div>
          <p className="eyebrow">
            {dateText(workout.date, {
              weekday: 'long',
              day: 'numeric',
              month: 'long',
              year: 'numeric',
            })}
          </p>
          <h1 className="page-title">{workout.name}</h1>
        </div>
      </div>

      <dl className="stat-grid">
        {stats.map(([label, value]) => (
          <div key={label} className="stat">
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>

      <div className="account-cards">
        {exercises.map((e, i) => (
          <section key={i} className="card">
            <h2 className="card-title">{e.name}</h2>
            <ol className="set-list">
              {e.sets.map((s, j) => (
                <li key={j}>
                  {s.type && <span className="row-sub">{typeName(s.type)} · </span>}
                  {s.side && `${s.side} · `}
                  {fromKg(s.weightKg + (s.bodyWeightKg ?? 0), unit)} {unit} × {s.reps}
                  {s.bodyWeightKg != null && (
                    <span className="row-sub">
                      {' '}
                      · body weight{s.weightKg ? ` + ${fromKg(s.weightKg, unit)}` : ''}
                    </span>
                  )}
                </li>
              ))}
            </ol>
          </section>
        ))}
      </div>

      <div className="nav-brand">
        <img className="logo-mark" src={logo} alt="" />
        <span>{appName}</span>
      </div>
    </div>
  );
});

export default WorkoutShareCard;
