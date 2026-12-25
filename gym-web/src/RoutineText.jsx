import { t } from './text';

// A routine in a list: its name, its exercises, and whose it is when a PT made it
export default function RoutineText({ routine: r, from }) {
  return (
    <span className="row-text">
      {r.name}
      <span className="row-sub">
        {r.exercises.map((e) => e.name).join(', ') || t('routineText.itsExercisesWereDeleted')}
      </span>
      {r.fromPt && <span className="row-sub from-pt">{from}</span>}
    </span>
  );
}
