import { useEffect, useMemo, useRef, useState } from 'react';
import { getBest } from './api';
import { plannedDraft, routinePlan } from './Draft';
import { keptExercises } from './exerciseCache';
import { Play } from './icons';
import { stepKg, suggest } from './progression';
import { userIdOf } from './outbox';
import { fromKg, weightUnit } from './units';
import useLoad from './useLoad';
import { shortDate } from './week';

// The top of the dashboard: the routine to do next (nextRoutine.js) on its own card, the muscles it
// works, when it was last done, and for Plus the weight to try on its first exercise. Start lays it
// out and hands it to `onStart`; `onPickOther` opens the Workout tab's routines, for a different one today
export default function NextUp({ token, plus, next, onStart, onPickOther }) {
  const { routine, last } = next;
  const first = routine.exercises[0];
  const unit = weightUnit();
  // Each exercise's main muscle, from the library kept on this phone: no download for one line.
  // Left out until the library has been downloaded once (adding an exercise does it)
  const muscles = useMemo(() => {
    const library = keptExercises(userIdOf(token)) ?? [];
    const names = routine.exercises.map(
      (e) => library.find((x) => x.id === e.exerciseId)?.primaryMuscles[0],
    );
    return [...new Set(names.filter(Boolean))]
      .slice(0, 4)
      .map((m) => m[0].toUpperCase() + m.slice(1))
      .join(' · ');
  }, [token, routine]);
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
    <section className="card hero next-up" aria-labelledby="next-title">
      <div className="next-text">
        <p className="row-sub">Up next</p>
        <h2 id="next-title" className="next-title">
          {routine.name}
        </h2>
        {muscles && <p className="row-sub">{muscles}</p>}
        {last && <p className="row-sub">Last done {shortDate(last)}</p>}
        {plus !== false && !ready ? (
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
      <Plate unit={unit} />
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
      <Plate unit={weightUnit()} />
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

// A red 25 kg plate (55 lb), the card's picture
function Plate({ unit }) {
  return (
    <svg className="next-plate" viewBox="0 0 96 96" aria-hidden="true">
      <circle cx="48" cy="48" r="46" fill="var(--plate-red)" />
      <circle cx="48" cy="48" r="36" fill="none" stroke="#a92420" strokeWidth="2" />
      <circle cx="48" cy="48" r="13" fill="var(--hero)" stroke="#a92420" strokeWidth="4" />
      <text x="48" y="25" textAnchor="middle" fontWeight="800" fontSize="12" fill="#fff">
        {unit === 'lb' ? '55 LB' : '25 KG'}
      </text>
    </svg>
  );
}
