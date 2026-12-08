import { useEffect, useRef, useState } from 'react';
import { getBest } from './api';
import { plannedDraft, routinePlan } from './Draft';
import { Play } from './icons';
import { stepKg, suggest } from './progression';
import { fromKg, weightUnit } from './units';
import useLoad from './useLoad';
import { shortDate } from './week';

// The top of the dashboard: the routine to do next (nextRoutine.js), when it was last done, and for
// Plus the weight to try on its first exercise. Start lays it out and hands it to `onStart`.
// `older`: History has workouts older than those loaded, so one not found may have been done before
export default function NextUp({ token, plus, date, next, older, onStart }) {
  const { routine, last } = next;
  const first = routine.exercises[0];
  const unit = weightUnit();
  // Without Plus, or with nothing to go on, the line is left out. useLoad shows the last answer
  // while the next loads, so each says which exercise it's for. Kept by name, so the dashboard
  // opened again has it at once
  const key = `${first.exerciseId}-${first.reps}`;
  const { data: best } = useLoad(
    () =>
      plus
        ? getBest(token, first.exerciseId, first.reps).then(
            (b) => ({ ...b, for: key }),
            () => ({ for: key }),
          )
        : null,
    [token, plus, first.exerciseId, first.reps, key],
    `best-${key}`,
  );
  const ready = best?.for === key;
  const tip = plus && ready && suggest(best.next, stepKg(first.equipment, unit));
  const [starting, setStarting] = useState(false);

  // Left while it lays the workout out (a past workout opened, or one started): it's dropped, as on
  // the routine list, or it would replace what's open now
  const left = useRef(false);
  useEffect(() => {
    left.current = false; // StrictMode mounts twice
    return () => {
      left.current = true;
    };
  }, []);

  async function start() {
    setStarting(true);
    const draft = await plannedDraft(token, routine.name, routinePlan(routine));
    if (!left.current) onStart(draft);
  }

  return (
    <div className="page-head next-up">
      <div>
        <p className="row-sub">{date}</p>
        <h1 className="page-title today-title">{routine.name}</h1>
        <p className="row-sub">
          {last
            ? `Last done ${shortDate(last)}`
            : older
              ? 'Not in your last 200 workouts'
              : 'Not done yet'}
        </p>
        {plus && !ready ? (
          // Its place held while the weight loads: the line itself, its words hidden on grey, so it
          // wraps, and moves Start, as the real one will. Keys, so the real one fades in afresh
          <p className="next-tip" key="wait" aria-hidden="true">
            <span className="skeleton-text">
              Try 000.0 {unit} on {first.name}: you hit every rep last time.
            </span>
          </p>
        ) : (
          tip && (
            <p className="next-tip" key="tip">
              {tip.up
                ? `Try ${fromKg(tip.kg, unit)} ${unit} on ${first.name}: you hit every rep last time.`
                : `Stay at ${fromKg(tip.kg, unit)} ${unit} on ${first.name}, and aim to hit every rep.`}
            </p>
          )
        )}
      </div>
      <button className="pill-btn filled" type="button" disabled={starting} onClick={start}>
        <Play size={16} />
        {starting ? 'Starting…' : `Start ${routine.name}`}
      </button>
    </div>
  );
}
