import { useEffect, useRef, useState } from 'react';
import { getBest } from './api';
import Barbell from './Barbell';
import { plannedDraft, routinePlan } from './Draft';
import { Play } from './icons';
import { sideFor } from './plates';
import { stepKg, suggest } from './progression';
import { fromKg, weightUnit } from './units';
import useLoad from './useLoad';
import { shortDate } from './week';

// The dashboard's main card: the routine to do next (nextRoutine.js), when it was last done, and the bar
// loaded for its first exercise, with for Plus why that weight. Start lays it out and hands it to
// `onStart`; `onPickOther` opens the Workout tab's routines, for a different one today
export default function NextUp({ token, plus, next, onStart, onPickOther }) {
  const { routine, last } = next;
  const first = routine.exercises[0];
  const unit = weightUnit();
  // Last time's sets, and for Plus what to try after them. useLoad shows the last answer while the
  // next loads, so each says which exercise it's for. Kept by name, so the dashboard opened again
  // has it at once. Not asked for when the routine's own weight is all there is to show
  const ask = plus || first.weightKg == null;
  const key = `${first.exerciseId}-${first.reps}`;
  const { data: best } = useLoad(
    () =>
      ask
        ? getBest(token, first.exerciseId, first.reps).then(
            (b) => ({ ...b, for: key }),
            () => ({ for: key }),
          )
        : null,
    [token, ask, first.exerciseId, first.reps, key],
    `best-${key}`,
  );
  const ready = best?.for === key;
  const tip = plus && ready && suggest(best.next, stepKg(first.equipment, unit));
  // The weight its first set opens with (workout.js filled); none yet for one never done
  const kg = tip?.kg ?? first.weightKg ?? (ready ? best.previous?.[0]?.weightKg : null);
  const weight = kg > 0 ? fromKg(kg, unit) : 0;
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
    <section className="card hero next-up" aria-labelledby="next-title">
      <div className="next-text">
        <p className="row-sub">Up next</p>
        <h2 id="next-title" className="next-title">
          {routine.name}
        </h2>
        {last && <p className="row-sub">Last done {shortDate(last)}</p>}
      </div>
      {first.equipment === 'barbell' && <Barbell side={sideFor(weight, unit)} unit={unit} both />}
      <div className="next-text">
        <p className="next-first">
          <strong>
            {first.name}
            {weight > 0 && `, ${weight} ${unit}`}
          </strong>
          <span className="row-sub">First exercise</span>
        </p>
        {plus !== false && !ready ? (
          // Its place held while the weight loads: the line itself, its words hidden on grey.
          // Keys, so the real one fades in afresh
          <p className="row-sub next-tip" key="wait" aria-hidden="true">
            <span className="skeleton-text">Up from last time: you hit every rep.</span>
          </p>
        ) : (
          tip && (
            <p className="row-sub next-tip" key="tip">
              {tip.up
                ? 'Up from last time: you hit every rep.'
                : 'Same as last time: aim to hit every rep.'}
            </p>
          )
        )}
      </div>
      <div className="next-actions">
        {/* Not the routine's name: a long one wouldn't fit. Screen readers hear it with the button */}
        <button
          className="pill-btn filled red wide start"
          type="button"
          aria-describedby="next-title"
          disabled={starting}
          onClick={start}
        >
          <Play size={16} />
          {starting ? 'Starting…' : 'Start workout'}
        </button>
        {onPickOther && (
          <button className="ghost-btn" type="button" onClick={onPickOther}>
            Pick another routine
          </button>
        )}
      </div>
    </section>
  );
}

// The card's place held while the routines and History load: the same card, its words on grey and
// its buttons not working yet, so the cards under it don't move when it comes
export function NextUpWaiting() {
  return (
    <section className="card hero next-up" aria-hidden="true">
      <div className="next-text">
        <p className="row-sub">Up next</p>
        <h2 className="next-title">
          <span className="skeleton-text">Push day</span>
        </h2>
        <p className="row-sub">
          <span className="skeleton-text">Last done Fri 11 Dec</span>
        </p>
      </div>
      <Barbell side={[]} unit={weightUnit()} both />
      <div className="next-text">
        <p className="next-first">
          <span className="skeleton-text">Squat, 100 kg</span>
        </p>
      </div>
      <div className="next-actions">
        <button className="pill-btn filled red wide start" type="button" disabled>
          <Play size={16} />
          Start workout
        </button>
        <button className="ghost-btn" type="button" disabled>
          Pick another routine
        </button>
      </div>
    </section>
  );
}
