import { forwardRef } from 'react';
import logo from './logo.svg';
import { Body } from './musclemap';
import { typeName } from './setTypes';
import { fromKg } from './units';
import { dateText, duration } from './week';

// The picture that gets exported (see .share-card in index.css): the app's colours and font, laid
// out as a poster. Each set is a chip, so a full workout still fits one phone screen
// `library` (the exercises with their muscles) fills in the body; without it the body is left out
const WorkoutShareCard = forwardRef(function WorkoutShareCard(
  { workout, unit, volume, library },
  ref,
) {
  // Warm-ups are left out, as they are in the volume
  const exercises = workout.exercises
    .map((e) => ({ ...e, sets: e.sets.filter((s) => s.type !== 'warmup') }))
    .filter((e) => e.sets.length > 0);

  // The muscles worked: full where an exercise aims at them, dimmer where it only helps
  const shades = {};
  for (const e of exercises) {
    const ex = library?.find((x) => x.id === e.exerciseId);
    ex?.secondaryMuscles.forEach((m) => (shades[m] ??= 0.4));
    ex?.primaryMuscles.forEach((m) => (shades[m] = 1));
  }

  const stats = [
    ['Duration', workout.durationSec ? duration(workout.durationSec) : '–'],
    ['Sets', workout.sets],
    ['Volume', `${Math.round(fromKg(volume, unit)).toLocaleString()} ${unit}`],
  ];

  // "BW + 10 kg" on a bodyweight set: what lifters write, shorter than the page's total + note
  const load = (s) =>
    s.bodyWeightKg == null
      ? `${fromKg(s.weightKg, unit)} ${unit}`
      : `BW${s.weightKg ? ` + ${fromKg(s.weightKg, unit)} ${unit}` : ''}`;

  return (
    <div ref={ref} className="share-card">
      <header>
        <p className="eyebrow">
          {dateText(workout.date, {
            weekday: 'long',
            day: 'numeric',
            month: 'long',
            year: 'numeric',
          })}
        </p>
        <h1 className="share-title">{workout.name}</h1>
      </header>

      <dl className="share-stats">
        {stats.map(([label, value]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>

      {Object.keys(shades).length > 0 && (
        <div className="share-body">
          <Body shades={shades} />
        </div>
      )}

      <ol className="share-sections">
        {exercises.map((e, i) => (
          <li key={i}>
            <h2>{e.name}</h2>
            <ul className="share-sets">
              {e.sets.map((s, j) => (
                <li key={j}>
                  {(s.type || s.side) && (
                    <span className="share-muted">
                      {[s.type && typeName(s.type), s.side].filter(Boolean).join(' · ')} ·{' '}
                    </span>
                  )}
                  {load(s)} × {s.reps}
                </li>
              ))}
            </ul>
          </li>
        ))}
      </ol>

      <footer className="share-foot">
        <span className="nav-brand">
          <img className="logo-mark" src={logo} alt="" />
          BarMetric
        </span>
        barmetric.app
      </footer>
    </div>
  );
});

export default WorkoutShareCard;
