import { useId, useReducer, useState } from 'react';
import { clock, ownRest, restSeconds, setOwnRest } from './Draft';
import ErrorMsg from './ErrorMsg';
import Field from './Field';
import { Check } from './icons';
import { decimal, digits, rangeCheck } from './numberInput';
import { isOneSided } from './oneSided';
import { KIT } from './plates';
import { validSet } from './setLimits';
import { nextType, setLabel, typeName } from './setTypes';
import { bodyWeightCheck, fromKg, toKg } from './units';
import useFieldError from './useFieldError';
import useSubmit from './useSubmit';
import warmups from './warmups';
import {
  filled,
  isBodyweight,
  target,
  withNewSet,
  withoutSet,
  withSet,
  withUnilateral,
  withWarmups,
} from './workout';

// The rests an exercise's card offers, in seconds; short ones for curls and raises
const REST_CHOICES = [30, 45, 60, 90, 120, 180, 240, 300];

// One exercise in the workout in progress: its rest, Plus's advice, and one row per set.
// `suggestion` is today's weight from Plus (workout.js), or null. `onChange(change)` applies
// change(exercise) to it; `onTick(j)` ticks or unticks set j, which WorkoutScreen does because it
// also checks for a PR and starts the rest. `onRemoveLastSet` is the × of its only set, which takes
// the exercise with it, so WorkoutScreen asks first. On a bodyweight exercise, `bodyKg` is the
// workout's body weight (null = not known yet), and `onBodyWeight(kg)` saves one typed in
export default function ExerciseCard({
  exercise,
  unit,
  showRir,
  past,
  suggestion,
  bodyKg,
  onBodyWeight,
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
  const bodyweight = isBodyweight(e.equipment);
  // Kept while it's on (laid out like last time), so it can still be turned off
  const sides = isOneSided(e.name) || e.unilateral;
  // A barbell's warm-ups, from the first working set's weight on the usual bar. None once that set
  // or a warm-up before it is ticked, or when it's no heavier than the bar
  const first = e.sets.findIndex((s) => s.type !== 'warmup');
  const warmupSets =
    e.equipment === 'barbell' && first !== -1 && !e.sets.slice(0, first + 1).some((s) => s.done)
      ? warmups(Number(filled(e, first, opts).weight), KIT[unit].bars[0], KIT[unit].plates)
      : [];

  return (
    <section className="card" aria-label={e.name}>
      {/* With Unilateral and Plates both there, the name gets a row of its own: a phone's card is
          too narrow for all four */}
      <div className={`exercise-head${sides && e.equipment === 'barbell' ? ' stacked' : ''}`}>
        <h2 className="card-title">{e.name}</h2>
        {sides && (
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
      {bodyweight &&
        (bodyKg != null ? (
          <p className="body-weight">
            <span>Body weight</span>{' '}
            <strong>
              {fromKg(bodyKg, unit)} {unit}
            </strong>{' '}
            <span>Any added weight goes in +{unit}</span>
          </p>
        ) : (
          <BodyWeightAsk unit={unit} onSave={onBodyWeight} />
        ))}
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
            <th scope="col">{bodyweight ? `+${unit}` : unit}</th>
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
              bodyweight={bodyweight}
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
      <div className="set-actions">
        <button className="add-btn" type="button" onClick={() => onChange(withNewSet)}>
          + Add set
        </button>
        {e.equipment === 'barbell' && (
          <button
            className="outline-btn"
            type="button"
            aria-label={`Warm-up sets for ${e.name}`}
            disabled={!warmupSets.length}
            onClick={() => onChange((x) => withWarmups(x, warmupSets))}
          >
            Warm-up
          </button>
        )}
      </div>
      {/* 500 is the API's cap */}
      <textarea
        className="exercise-notes"
        rows={1}
        maxLength={500}
        aria-label={`Notes on ${e.name}`}
        placeholder="Add a note"
        value={e.notes ?? ''}
        onChange={(ev) => onChange((x) => ({ ...x, notes: ev.target.value }))}
      />
    </section>
  );
}

// No weigh-in yet: asks for the member's body weight, which is saved as today's weigh-in
function BodyWeightAsk({ unit, onSave }) {
  const id = useId();
  const [weight, setWeight] = useState('');
  const { loading, message, run } = useSubmit();
  return (
    <>
      <form
        className="weigh-in"
        onSubmit={(ev) => {
          ev.preventDefault();
          run(() => onSave(toKg(Number(weight), unit)));
        }}
      >
        <Field
          id={id}
          label={`Your body weight (${unit})`}
          {...bodyWeightCheck(weight, unit)}
          inputMode="decimal"
          value={weight}
          onChange={decimal(setWeight)}
        />
        <button className="outline-btn" type="submit" disabled={loading || !(Number(weight) > 0)}>
          {loading ? 'Saving…' : 'Save'}
        </button>
      </form>
      <ErrorMsg>{message}</ErrorMsg>
    </>
  );
}

// One set: its type, last time's numbers, the boxes, and its tick. `ready` is what ticking would
// log (workout.js filled). On a bodyweight exercise the weight box is the added weight
function SetRow({
  set: s,
  prev,
  label,
  unit,
  showRir,
  bodyweight,
  goal,
  ready,
  targetReps,
  onChange,
  onTick,
  onRemove,
}) {
  // A warm-up the Warm-up button added has an empty one (workout.js withWarmups)
  const had = prev?.reps != null;
  const prevWeight = had ? fromKg(prev.weightKg, unit) : '';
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
        <td className="prev">{had ? `${prevWeight}\u00a0× ${prev.reps}` : '–'}</td>
        <td className="weight">
          <input
            inputMode="decimal"
            enterKeyHint="next"
            aria-label={`Set ${label} ${bodyweight ? 'added weight' : 'weight'} in ${unit}`}
            // What ticking would log: today's target, else last time's, else 0 added
            placeholder={ready.weight}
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
