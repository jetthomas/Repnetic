import usePhone from './usePhone';
import { t } from './text';

// A routine in a list: its name, its exercises (on a phone the first, and how many more, as its buttons leave
// the list a narrow column), and whose it is when a PT made it
export default function RoutineText({ routine: r, from }) {
  const phone = usePhone();
  const names = r.exercises.map((e) => e.name);
  return (
    <span className="row-text">
      {r.name}
      <span className="row-sub">
        {phone && names.length > 1
          ? t('routineText.andMore', { name: names[0], n: names.length - 1 })
          : names.join(', ') || t('routineText.itsExercisesWereDeleted')}
      </span>
      {r.fromPt && <span className="row-sub from-pt">{from}</span>}
    </span>
  );
}
