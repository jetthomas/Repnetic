import { Play } from './icons';
import { t } from './text';

// Up next's place when there's no routine to put there: the workout in progress to go back to
// (`draft`; `elsewhere`: started on another device), or a Start of its own. `any`: they've logged a workout before.
// `onPlans`: given while the member has no routines, so a new one can pick a ready-made plan.
// `waiting`: holding its place while the dashboard loads, so its buttons don't work yet
export default function WorkoutCard({ draft, elsewhere, any, waiting, onStart, onPlans }) {
  const sets = draft?.exercises.flatMap((e) => e.sets) ?? [];
  // A new member: a plan to follow is the way in, ahead of an empty workout
  const fresh = !draft && !any && !!onPlans;

  return (
    <section className="card hero next-up" aria-labelledby="workout-title">
      <div className="next-text">
        {draft && (
          <p className="row-sub">
            {elsewhere
              ? t('workoutCard.workoutInProgressFromAnother')
              : t('workoutCard.workoutInProgress')}
          </p>
        )}
        <h2 id="workout-title" className="next-title">
          {draft ? draft.name || t('workoutCard.workout') : t('workoutCard.workout')}
        </h2>
        {sets.length > 0 && (
          <p className="row-sub">
            {t('workoutCard.ofSetsDone', {
              done: sets.filter((s) => s.done).length,
              n: sets.length,
            })}
          </p>
        )}
        {!draft && !any && (
          <p className="row-sub">
            {onPlans
              ? t('workoutCard.noWorkoutsYetStartOne')
              : t('workoutCard.noWorkoutsYetStartYour')}
          </p>
        )}
        {!draft && any && onPlans && (
          <p className="row-sub">{t('workoutCard.makeARoutineOnThe')}</p>
        )}
      </div>
      <div className="next-actions">
        {fresh && (
          <button
            className="pill-btn filled red wide start"
            type="button"
            disabled={waiting}
            onClick={onPlans}
          >
            {t('workoutCard.readyMadePlans')}
          </button>
        )}
        <button
          className={fresh ? 'ghost-btn' : 'pill-btn filled red wide start'}
          type="button"
          disabled={waiting}
          onClick={onStart}
        >
          {!fresh && <Play size={16} />}
          {draft
            ? t('workoutCard.resumeWorkout')
            : fresh
              ? t('workoutCard.startEmptyWorkout')
              : t('workoutCard.startWorkout')}
        </button>
      </div>
    </section>
  );
}
