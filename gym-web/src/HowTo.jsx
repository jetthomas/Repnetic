import { useId } from 'react';
import { getHowTo } from './api';
import ErrorMsg from './ErrorMsg';
import useLoad from './useLoad';
import useModal, { closeOnBackdrop } from './useModal';
import { muscleName } from './muscles';
import { listOf, t } from './text';
import rich from './rich';

const and = (muscles) => listOf(muscles.map(muscleName));

// How to do an exercise from the library (Plus): the muscles it works, then the steps. A step's
// "Tip: …" goes on a grey line of its own, so the step reads on its own mid-set
export function HowToSteps({ token, exercise }) {
  const { data, error } = useLoad(
    () => getHowTo(token, exercise.id),
    [token, exercise.id],
    `how-to-${exercise.id}`,
  );
  const { primaryMuscles, secondaryMuscles } = exercise;
  return (
    <div className="how-to">
      <p>
        {secondaryMuscles.length > 0
          ? rich('howTo.worksAndAlso', [<strong />], {
              main: and(primaryMuscles),
              others: and(secondaryMuscles),
            })
          : rich('howTo.works', [<strong />], { main: and(primaryMuscles) })}
      </p>
      {data ? (
        // The numbers are drawn by index.css, and Safari takes a list without its own for no list
        <ol role="list">
          {data.steps.map((step, i) => {
            const [text, ...tips] = step.split(/\s+(?=\(?Tip:)/);
            return (
              <li key={i}>
                {text}
                {tips.map((tip) => (
                  <p key={tip}>{tip}</p>
                ))}
              </li>
            );
          })}
        </ol>
      ) : (
        !error && <p role="status">{t('howTo.loading')}</p>
      )}
      {!data && <ErrorMsg>{error}</ErrorMsg>}
    </div>
  );
}

// The same in a pop-up of its own, from the ⋯ menu of an exercise in the workout
export default function HowTo({ token, exercise, onClose }) {
  const ref = useModal();
  const id = useId();
  return (
    <dialog
      ref={ref}
      className="sheet how-to-sheet"
      aria-labelledby={id}
      // Tapping outside closes it
      closedby="any"
      onCancel={onClose}
      onClick={closeOnBackdrop(onClose)}
    >
      <div className="section-head split-head">
        <h2 id={id}>
          <span className="visually-hidden">{t('howTo.howToDo')} </span>
          {exercise.name}
        </h2>
        <button className="pill-btn" type="button" onClick={onClose}>
          {t('howTo.close')}
        </button>
      </div>
      <HowToSteps token={token} exercise={exercise} />
    </dialog>
  );
}
