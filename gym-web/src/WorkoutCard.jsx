import { Play } from './icons';

// Up next's place when there's no routine to put there: the workout in progress to go back to
// (`draft`; `elsewhere`: started on another device), or a Start of its own. `any`: they've logged a workout before.
// `onPlans`: given while the member has no routines, so a new one can pick a ready-made plan
export default function WorkoutCard({ draft, elsewhere, any, onStart, onPlans }) {
  const sets = draft?.exercises.flatMap((e) => e.sets) ?? [];
  // A new member: a plan to follow is the way in, ahead of an empty workout
  const fresh = !draft && !any && !!onPlans;

  return (
    <section className="card hero next-up" aria-labelledby="workout-title">
      <div className="next-text">
        {draft && (
          <p className="row-sub">Workout in progress{elsewhere && ', from another device'}</p>
        )}
        <h2 id="workout-title" className="next-title">
          {draft ? draft.name || 'Workout' : 'Workout'}
        </h2>
        {sets.length > 0 && (
          <p className="row-sub">
            {sets.filter((s) => s.done).length} of {sets.length} sets done
          </p>
        )}
        {!draft && !any && (
          <p className="row-sub">
            {onPlans
              ? 'No workouts yet. Start one, or follow a ready-made plan.'
              : 'No workouts yet. Start your first one.'}
          </p>
        )}
        {!draft && any && onPlans && (
          <p className="row-sub">Make a routine on the Workout tab and the next one shows here.</p>
        )}
      </div>
      <div className="next-actions">
        {fresh && (
          <button className="pill-btn filled red wide start" type="button" onClick={onPlans}>
            Ready-made plans
          </button>
        )}
        <button
          className={fresh ? 'ghost-btn' : 'pill-btn filled red wide start'}
          type="button"
          onClick={onStart}
        >
          {!fresh && <Play size={16} />}
          {draft ? 'Resume workout' : fresh ? 'Start empty workout' : 'Start workout'}
        </button>
      </div>
    </section>
  );
}
