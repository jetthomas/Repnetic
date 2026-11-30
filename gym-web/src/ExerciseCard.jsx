import { useId, useReducer } from 'react';
import { clock, ownRest, restSeconds, setOwnRest } from './Draft';
import { Check } from './icons';
import { decimal, digits, rangeCheck } from './numberInput';
import { validSet } from './setLimits';
import { nextType, setLabel, typeName } from './setTypes';
import { fromKg } from './units';
import useFieldError from './useFieldError';
import { filled, target, withNewSet, withoutSet, withSet, withUnilateral } from './workout';

// The rests an exercise's card offers, in seconds; short ones for curls and raises
const REST_CHOICES = [30, 45, 60, 90, 120, 180, 240, 300];

// One exercise in the workout in progress: its rest, Plus's advice, and one row per set.
// `suggestion` is today's weight from Plus (workout.js), or null. `onChange(change)` applies
// change(exercise) to it; `onTick(j)` ticks or unticks set j, which WorkoutScreen does because it
// also checks for a PR and starts the rest. `onRemoveLastSet` is the × of its only set, which takes
// the exercise with it, so WorkoutScreen asks first
export default function ExerciseCard({
  exercise,
  unit,
  showRir,
  past,
  suggestion,
  onChange,
  onTick,
  onPlates,
  onRemove,
  onRemoveLastSet,
}) {
  // The rest picked is kept in localStorage (Draft.jsx), so this draws the card again after a pick
  const [, restPicked] = useReducer((n) => n + 1, 0);
  const e = exercise;
  const opts = { unit, showRir, suggestion };
  const anyDone = e.sets.some((s) => s.done);

  return (
    <section className="card" aria-label={e.name}>
      <div className="exercise-head">
        <h2 className="card-title">{e.name}</h2>
        {e.equipment !== 'barbell' && (
          <label className="check">
            <input
              type="checkbox"
              checked={!!e.unilateral}
              disabled={anyDone}
              onChange={(ev) => onChange((x) => withUnilateral(x, ev.target.checked))}
            />
            Unilateral
          </label>
        )}
        {e.equipment === 'barbell' && (
          <button
            className="ghost-btn"
            type="button"
            aria-label={`Plates for ${e.name}`}
            // The next set to do, or the last once all are ticked; the sheet takes any weight
            onClick={() => {
              const j = e.sets.findIndex((s) => !s.done);
              const k = j === -1 ? e.sets.length - 1 : j;
              onPlates(k >= 0 ? filled(e, k, opts).weight : '');
            }}
          >
            Plates
          </button>
        )}
        <button
          className="ghost-btn danger"
          type="button"
          aria-label={`Remove ${e.name}`}
          onClick={onRemove}
        >
          Remove
        </button>
      </div>
      {/* A typed-in workout has no rests to time */}
      {!past && (
        <label className="rest-pick">
          Rest
          <select
            className="role-select"
            aria-label={`Rest after ${e.name}`}
            value={ownRest(e.id)}
            onChange={(ev) => {
              setOwnRest(e.id, Number(ev.target.value));
              restPicked();
            }}
          >
            <option value={0}>Default ({clock(restSeconds() * 1000)})</option>
            {REST_CHOICES.map((s) => (
              <option key={s} value={s}>
                {clock(s * 1000)}
              </option>
            ))}
          </select>
        </label>
      )}
      {suggestion && (
        <p className="row-sub">
          {suggestion.up
            ? `Try ${fromKg(suggestion.kg, unit)} ${unit} today: you hit every rep last time.`
            : `Stay at ${fromKg(suggestion.kg, unit)} ${unit} today, and aim to hit every rep.`}
        </p>
      )}
      <table className="set-table">
        <thead>
          <tr>
            <th scope="col">Set</th>
            <th scope="col">Previous</th>
            <th scope="col">{unit}</th>
            <th scope="col">Reps</th>
            {showRir && <th scope="col">RIR</th>}
            <th scope="col">
              <span className="visually-hidden">Done</span>
            </th>
            <th scope="col">
              <span className="visually-hidden">Remove</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {e.sets.map((s, j) => (
            <SetRow
              key={j}
              set={s}
              prev={e.previous[j]}
              label={setLabel(e.sets, j)}
              unit={unit}
              showRir={showRir}
              // The grey hints: today's target for a working set, else last time's
              goal={target(e, s, suggestion)}
              ready={filled(e, j, opts)}
              targetReps={e.targetReps}
              onChange={(patch) => onChange((x) => withSet(x, j, patch))}
              onTick={() => onTick(j)}
              onRemove={
                e.sets.length > 1 ? () => onChange((x) => withoutSet(x, j)) : onRemoveLastSet
              }
            />
          ))}
        </tbody>
      </table>
      <button className="add-btn" type="button" onClick={() => onChange(withNewSet)}>
        + Add set
      </button>
    </section>
  );
}

// One set: its type, last time's numbers, the boxes, and its tick. `ready` is what ticking would
// log (workout.js filled)
function SetRow({
  set: s,
  prev,
  label,
  unit,
  showRir,
  goal,
  ready,
  targetReps,
  onChange,
  onTick,
  onRemove,
}) {
  const prevWeight = prev ? fromKg(prev.weightKg, unit) : '';
  // As typed, like validSet; a blank box is fine, as ticking fills it from its hint
  const id = useId();
  const weightCheck = rangeCheck(s.weight, 0, 1000, `Weight must be 0 to 1,000 ${unit}.`);
  const repsCheck = rangeCheck(s.reps, 1, 1000, 'Reps must be 1 to 1,000.');
  const weight = useFieldError({
    ...weightCheck,
    errorId: `${id}-weight`,
    onChange: decimal((v) => onChange({ weight: v })),
  });
  const reps = useFieldError({
    ...repsCheck,
    errorId: `${id}-reps`,
    onChange: digits((v) => onChange({ reps: v })),
  });
  return (
    <>
      <tr className={[s.done && 'done', s.pr && 'pr'].filter(Boolean).join(' ')}>
        <th scope="row">
          {/* One tap steps the set through normal, warm-up, drop and failure */}
          <button
            className={`set-type ${s.type ?? ''}`}
            type="button"
            aria-label={`Set ${label}: ${typeName(s.type)}. Change set type`}
            onClick={() => onChange({ type: nextType(s.type) })}
          >
            {label}
          </button>
        </th>
        <td className="prev">{prev ? `${prevWeight}\u00a0× ${prev.reps}` : '–'}</td>
        <td className="weight">
          <input
            inputMode="decimal"
            enterKeyHint="next"
            aria-label={`Set ${label} weight in ${unit}`}
            placeholder={goal.kg != null ? fromKg(goal.kg, unit) : prevWeight}
            value={s.weight}
            readOnly={s.done}
            {...weight.props}
          />
        </td>
        <td>
          <input
            inputMode="numeric"
            enterKeyHint="next"
            aria-label={`Set ${label} reps`}
            placeholder={prev?.reps ?? targetReps ?? ''}
            value={s.reps}
            readOnly={s.done}
            {...reps.props}
          />
        </td>
        {showRir && (
          <td>
            <input
              inputMode="numeric"
              enterKeyHint="next"
              aria-label={`Set ${label} reps in reserve`}
              placeholder={goal.rir ?? ''}
              value={s.rir}
              readOnly={s.done}
              // 0 to 10
              onChange={(ev) =>
                /^(10|\d)?$/.test(ev.target.value) && onChange({ rir: ev.target.value })
              }
            />
          </td>
        )}
        <td>
          <button
            className="tick"
            type="button"
            aria-pressed={s.done}
            aria-label={`Set ${label} done`}
            // Nothing to log until there's a weight and at least 1 rep
            disabled={!s.done && !validSet(ready)}
            onClick={onTick}
          >
            <Check size={18} />
          </button>
        </td>
        <td>
          <button
            className="remove-set"
            type="button"
            aria-label={`Remove set ${label}`}
            onClick={onRemove}
          >
            ×
          </button>
        </td>
      </tr>
      {/* Under the set and across the table: the number columns are too narrow to hold it */}
      {(weight.shown || reps.shown) && (
        <tr className="set-error">
          <td colSpan={showRir ? 7 : 6}>
            {weight.shown && (
              <p id={`${id}-weight`} className="field-error">
                {weightCheck.error}
              </p>
            )}
            {reps.shown && (
              <p id={`${id}-reps`} className="field-error">
                {repsCheck.error}
              </p>
            )}
          </td>
        </tr>
      )}
    </>
  );
}
