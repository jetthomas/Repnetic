import { duration, shortDate } from './week';
import { t } from './text';

// A finished workout in a list: its name and day, then "15 sets in 52 min". The rest goes to the button
export default function WorkoutRow({ workout: w, ...rest }) {
  return (
    <button className="row" type="button" {...rest}>
      <span className="row-text">
        {w.name}
        <span className="row-sub">{shortDate(w.date)}</span>
      </span>
      <span className="row-end">
        {w.durationSec
          ? t('workoutRow.setsIn', { n: w.sets, duration: duration(w.durationSec) })
          : t('workoutRow.sets', { n: w.sets })}
      </span>
    </button>
  );
}
