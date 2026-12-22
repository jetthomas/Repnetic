import { Fragment } from 'react';
import { getClientWorkout } from './api';
import ErrorMsg from './ErrorMsg';
import SetList from './SetList';
import Skeleton from './Skeleton';
import SupersetLink from './SupersetLink';
import { weightUnit } from './units';
import useLoad from './useLoad';
import { dateText, volumeOf, workoutStats } from './week';

// One of a client's workouts, as their own page shows it (WorkoutDetail.jsx) but only to look at
export default function ClientWorkout({ token, id, ask, first, workout: workoutId, onBack }) {
  const { data: workout, error } = useLoad(
    () => ask(getClientWorkout(token, id, workoutId)),
    [token, id, ask, workoutId],
    `client-${id}-workout-${workoutId}`,
  );
  return (
    <main className="admin-content">
      <button className="ghost-btn back-btn" type="button" onClick={onBack}>
        Back to {first}
      </button>
      <ErrorMsg>{error}</ErrorMsg>
      {!workout && !error && <Skeleton cards={2} lines={4} />}
      {workout && (
        <>
          <div className="page-head">
            <div>
              <p className="eyebrow">
                {dateText(workout.date, { weekday: 'long', day: 'numeric', month: 'long' })}
              </p>
              <h1 className="page-title">{workout.name}</h1>
            </div>
          </div>
          <dl className="stat-grid stat-row">
            {workoutStats(workout, volumeOf(workout), weightUnit()).map(([label, value]) => (
              <div key={label} className="stat">
                <dt>{label}</dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>
          <div className="account-cards">
            {workout.notes && (
              <section className="card" aria-labelledby="notes-title">
                <h2 id="notes-title" className="eyebrow">
                  Notes
                </h2>
                <p className="notes-text">{workout.notes}</p>
              </section>
            )}
            {workout.exercises.map((e, i) => (
              <Fragment key={i}>
                <section className="card">
                  <h2 className="card-title">{e.name}</h2>
                  <SetList sets={e.sets} />
                  {e.notes && <p className="notes-text">{e.notes}</p>}
                </section>
                {e.supersetWithNext && i < workout.exercises.length - 1 && <SupersetLink on />}
              </Fragment>
            ))}
          </div>
        </>
      )}
    </main>
  );
}
