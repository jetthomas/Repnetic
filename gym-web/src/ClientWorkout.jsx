import { getClientWorkout } from './api';
import ErrorMsg from './ErrorMsg';
import Skeleton from './Skeleton';
import StatRow from './StatRow';
import { weightUnit } from './units';
import useLoad from './useLoad';
import { dateText, volumeOf, workoutStats } from './week';
import WorkoutCards from './WorkoutCards';
import { t } from './text';

// One of a client's workouts, as their own page shows it (WorkoutDetail.jsx) but only to look at
export default function ClientWorkout({ token, id, ask, first, workout: workoutId, onBack }) {
  const { data: workout, error } = useLoad(
    () => ask(getClientWorkout(token, id, workoutId)),
    [token, id, ask, workoutId],
    `client-${id}-workout-${workoutId}`,
  );
  return (
    <main className="admin-content narrow">
      <button className="ghost-btn back-btn" type="button" onClick={onBack}>
        {t('clientWorkout.backTo', { name: first })}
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
          <StatRow stats={workoutStats(workout, volumeOf(workout), weightUnit())} />
          <WorkoutCards workout={workout} head={(e) => <h2 className="card-title">{e.name}</h2>} />
        </>
      )}
    </main>
  );
}
