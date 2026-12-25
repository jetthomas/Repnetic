import { forwardRef } from 'react';
import Brand from './Brand';
import { Body } from './musclemap';
import { typeName } from './setTypes';
import { fromKg } from './units';
import { dateText, workoutStats } from './week';
import { num, t, TIMES } from './text';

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

  // "BW + 10 kg" on a bodyweight set: what lifters write, shorter than the page's total + note
  const load = (s) =>
    s.bodyWeightKg == null
      ? `${num(fromKg(s.weightKg, unit))} ${unit}`
      : s.weightKg
        ? t('workoutShareCard.bw', { weight: fromKg(s.weightKg, unit), unit })
        : t('workoutShareCard.bw2');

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
        {workoutStats(workout, volume, unit).map(([label, value]) => (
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
                  {/* Em spaces between the parts, not dots */}
                  {(s.type || s.side) && (
                    <span className="share-muted">
                      {[s.type && typeName(s.type), s.side].filter(Boolean).join('\u2003')}
                      {'\u2003'}
                    </span>
                  )}
                  {load(s)} {TIMES} {s.reps}
                </li>
              ))}
            </ul>
          </li>
        ))}
      </ol>

      <footer className="share-foot">
        <Brand />
        {t('workoutShareCard.repneticApp')}
      </footer>
    </div>
  );
});

export default WorkoutShareCard;
