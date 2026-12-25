import { Fragment } from 'react';
import SetList from './SetList';
import SupersetLink from './SupersetLink';
import { t } from './text';

// A finished workout's notes, then a card for each exercise. head(exercise, index): the top of its card
export default function WorkoutCards({ workout, head }) {
  return (
    <div className="account-cards">
      {workout.notes && (
        <section className="card" aria-labelledby="notes-title">
          <h2 id="notes-title" className="eyebrow">
            {t('workoutCards.notes')}
          </h2>
          <p className="notes-text">{workout.notes}</p>
        </section>
      )}
      {workout.exercises.map((e, i) => (
        <Fragment key={i}>
          <section className="card">
            {head(e, i)}
            <SetList sets={e.sets} />
            {e.notes && <p className="notes-text">{e.notes}</p>}
          </section>
          {e.supersetWithNext && i < workout.exercises.length - 1 && <SupersetLink on />}
        </Fragment>
      ))}
    </div>
  );
}
