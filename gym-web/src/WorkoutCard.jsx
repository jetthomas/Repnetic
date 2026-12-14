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
  const resume = !!loadDraft(userIdOf(token));
  const fresh = !last && !!onPlans && !resume;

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
            <h2 id="workout-title" className="section-title">
              Last workout
            </h2>
            <p className="row-sub">{shortDate(last.date)}</p>
          </div>
          <p className="last-sum">
            <strong>{last.name}</strong>{' '}
            <span className="row-sub">
              {last.sets} {last.sets === 1 ? 'set' : 'sets'}
              {last.durationSec ? ` in ${duration(last.durationSec)}` : ''}
            </span>
          </p>
          {exercises?.length > 0 && (
            <ul className="list card-rows">
              {exercises.map((e, i) => (
                <li key={i}>
                  {e.name}
                  {/* A pip a set, like the plates on a bar */}
                  <span className="pips" aria-hidden="true">
                    {e.sets.map((_, k) => (
                      <i key={k} />
                    ))}
                  </span>
                  <span className="visually-hidden">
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
        {/* A new member: a plan to follow is the way in, ahead of an empty workout */}
        {fresh && (
          <button className="pill-btn filled red" type="button" onClick={onPlans}>
            Ready-made plans
          </button>
        )}
        {!quiet && (
          <button
            className={fresh ? 'outline-btn' : 'pill-btn filled red'}
            type="button"
            onClick={onStart}
          >
            <Play size={16} />
            {resume ? 'Resume workout' : fresh ? 'Start empty workout' : 'Start workout'}
          </button>
        )}
      </div>
    </section>
  );
}
