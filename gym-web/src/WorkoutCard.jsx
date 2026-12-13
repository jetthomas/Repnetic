import { getWorkout } from './api';
import { loadDraft } from './Draft';
import { Play } from './icons';
import { userIdOf } from './outbox';
import { duration, shortDate } from './week';
import useLoad from './useLoad';

// The last workout and what was in it; a workout planner would show today's plan here instead.
// `quiet`: the next routine's Start is at the top of the dashboard, so this card has no Start of its
// own; the Workout tab still starts an empty one.
// `onPlans`: given while the member has no routines, so a new one can pick a ready-made plan
export default function WorkoutCard({ token, last, quiet, onStart, onOpen, onPlans }) {
  const id = last?.id;
  // Without this the card still shows the name and set count, so a failure is left out
  const { data: detail } = useLoad(
    () => (id ? getWorkout(token, id) : null),
    [token, id],
    `workout-${id}`,
  );

  // Ignores the exercises of a workout that's no longer the last one
  const exercises = id && detail?.id === id ? detail.exercises : null;

  return (
    <section className="card" aria-labelledby="workout-title">
      {!last && (
        <>
          <h2 id="workout-title" className="section-title">
            Workout
          </h2>
          <p className="hint">
            {onPlans
              ? 'No workouts yet. Start one, or follow a ready-made plan.'
              : 'No workouts yet. Start your first one.'}
          </p>
        </>
      )}
      {last && (
        <>
          <div className="card-top">
            <div>
              <h2 id="workout-title" className="section-title">
                {last.name}
              </h2>
              <p className="row-sub">
                Last trained {shortDate(last.date)}
                {last.durationSec ? ` for ${duration(last.durationSec)}` : ''}
              </p>
            </div>
            <dl className="card-stats">
              {exercises && (
                <div>
                  <dt>Exercises</dt>
                  <dd>{exercises.length}</dd>
                </div>
              )}
              <div>
                <dt>Sets</dt>
                <dd>{last.sets}</dd>
              </div>
            </dl>
          </div>
          {exercises?.length > 0 && (
            <ul className="list card-rows">
              {exercises.map((e, i) => (
                <li key={i}>
                  {e.name}
                  <span className="row-sub">
                    {e.sets.length} {e.sets.length === 1 ? 'set' : 'sets'}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
      <div className="card-actions">
        {last && (
          <button className="outline-btn" type="button" onClick={() => onOpen(last.id)}>
            View workout
          </button>
        )}
        {!last && onPlans && (
          <button className="outline-btn" type="button" onClick={onPlans}>
            Ready-made plans
          </button>
        )}
        {!quiet && (
          <button className="pill-btn filled" type="button" onClick={onStart}>
            <Play size={16} />
            {loadDraft(userIdOf(token)) ? 'Resume workout' : 'Start workout'}
          </button>
        )}
      </div>
    </section>
  );
}
