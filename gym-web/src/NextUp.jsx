import { useState } from 'react';
import { getBest } from './api';
import Barbell from './Barbell';
import { plannedDraft, routinePlan } from './Draft';
import { Play } from './icons';
import { sideFor } from './plates';
import { stepKg, suggest } from './progression';
import { fromKg, weightUnit } from './units';
import useLeft from './useLeft';
import useLoad from './useLoad';
import { shortDate } from './week';
import { num, t } from './text';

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

  const left = useLeft();

  async function start() {
    setStarting(true);
    const draft = await plannedDraft(token, routine.name, routinePlan(routine));
    if (!left.current) onStart(draft);
  }

  return (
    <section className="card hero next-up" aria-labelledby="next-title">
      <div className="next-text">
        <p className="row-sub">{t('nextUp.upNext')}</p>
        <h2 id="next-title" className="next-title">
          {routine.name}
        </h2>
        {last && <p className="row-sub">{t('nextUp.lastDone', { date: shortDate(last) })}</p>}
      </div>
      {first.equipment === 'barbell' && <Barbell side={sideFor(weight, unit)} unit={unit} both />}
      <div className="next-text">
        <p className="next-first">
          <strong>
            {first.name}
            {weight > 0 && `, ${num(weight)} ${unit}`}
          </strong>
          <span className="row-sub">{t('nextUp.firstExercise')}</span>
        </p>
        {plus !== false && !ready ? (
          // Its place held while the weight loads: the line itself, its words hidden on grey.
          // Keys, so the real one fades in afresh
          <p className="row-sub next-tip" key="wait" aria-hidden="true">
            <span className="skeleton-text">{t('nextUp.upFromLastTimeYou')}</span>
          </p>
        ) : (
          tip && (
            <p className="row-sub next-tip" key="tip">
              {tip.up ? t('nextUp.upFromLastTimeYou') : t('nextUp.sameAsLastTimeAim')}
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
          {starting ? t('nextUp.starting') : t('nextUp.startWorkout')}
        </button>
        {onPickOther && (
          <button className="ghost-btn" type="button" onClick={onPickOther}>
            {t('nextUp.pickAnotherRoutine')}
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
        <p className="row-sub">{t('nextUp.upNext')}</p>
        <h2 className="next-title">
          <span className="skeleton-text">{t('nextUp.pushDay')}</span>
        </h2>
        <p className="row-sub">
          <span className="skeleton-text">{t('nextUp.lastDoneFri11Dec')}</span>
        </p>
      </div>
      <Barbell side={[]} unit={weightUnit()} both />
      <div className="next-text">
        <p className="next-first">
          <span className="skeleton-text">{t('nextUp.squat100Kg')}</span>
        </p>
      </div>
      <div className="next-actions">
        <button className="pill-btn filled red wide start" type="button" disabled>
          <Play size={16} />
          {t('nextUp.startWorkout')}
        </button>
        <button className="ghost-btn" type="button" disabled>
          {t('nextUp.pickAnotherRoutine')}
        </button>
      </div>
    </section>
  );
}
