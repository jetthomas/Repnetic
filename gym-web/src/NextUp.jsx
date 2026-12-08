import { useState } from 'react';
import { getBest } from './api';
import { plannedDraft, routinePlan } from './Draft';
import { Play } from './icons';
import { stepKg, suggest } from './progression';
import { fromKg, weightUnit } from './units';
import useLoad from './useLoad';
import { shortDate } from './week';

// The top of the dashboard: the routine to do next (nextRoutine.js), when it was last done, and for
// Plus the weight to try on its first exercise. Start lays it out and hands it to `onStart`
export default function NextUp({ token, plus, date, next, onStart }) {
  const { routine, last } = next;
  const first = routine.exercises[0];
  const unit = weightUnit();
  // Without Plus, or with nothing to go on, the line is left out
  const { data: best } = useLoad(
    () => (plus && first ? getBest(token, first.exerciseId, first.reps).catch(() => null) : null),
    [token, plus, first],
  );
  const tip = first && suggest(best?.next, stepKg(first.equipment, unit));
  const [starting, setStarting] = useState(false);

  async function start() {
    setStarting(true);
    onStart(await plannedDraft(token, routine.name, routinePlan(routine)));
  }

  return (
    <div className="page-head next-up">
      <div>
        <p className="row-sub">{date}</p>
        <h1 className="page-title today-title">{routine.name}</h1>
        <p className="row-sub">{last ? `Last done ${shortDate(last)}` : 'Not done yet'}</p>
        {tip && (
          <p className="next-tip">
            {tip.up
              ? `Try ${fromKg(tip.kg, unit)} ${unit} on ${first.name}: you hit every rep last time.`
              : `Stay at ${fromKg(tip.kg, unit)} ${unit} on ${first.name}, and aim to hit every rep.`}
          </p>
        )}
      </div>
      <button className="pill-btn filled" type="button" disabled={starting} onClick={start}>
        <Play size={16} />
        {starting ? 'Starting…' : `Start ${routine.name}`}
      </button>
    </div>
  );
}
