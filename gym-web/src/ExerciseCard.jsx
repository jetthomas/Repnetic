import { useEffect, useId, useReducer, useState } from 'react';
import { clock, ownRest, restSeconds, setOwnRest } from './Draft';
import ErrorMsg from './ErrorMsg';
import FieldError from './FieldError';
import Field from './Field';
import { Check, ChevronDown } from './icons';
import MoreMenu from './MoreMenu';
import { decimal, digits, rangeCheck } from './numberInput';
import { isOneSided } from './oneSided';
import plates, { KIT } from './plates';
import { validSet } from './setLimits';
import { nextType, setLabel, typeName } from './setTypes';
import { bodyWeightCheck, fromKg, maxWeight, toKg } from './units';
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
  withSetAt,
  withUnilateral,
  withWarmups,
} from './workout';

// A plate's colour on its chip, as on a competition bar; the rest are plain
const PLATE_COLOURS = {
  kg: { 25: 'red', 20: 'blue', 15: 'yellow', 10: 'green' },
  lb: { 45: 'blue', 35: 'yellow', 25: 'green' },
};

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
  current, // the exercise being done now: the page's hero card
}) {
  // The rest picked is kept in localStorage (Draft.jsx), so this draws the card again after a pick
  const [, restPicked] = useReducer((n) => n + 1, 0);
  // The set just removed, which its row offers to put back for 5 seconds
  const [removed, setRemoved] = useState(null);
  // The note box shows once there's a note, or once + Add a note is tapped; until then, just the link
  const [noteOpen, setNoteOpen] = useState(() => !!exercise.notes);
  useEffect(() => {
    if (!removed) return;
    const timer = setTimeout(() => setRemoved(null), 5000);
    return () => clearTimeout(timer);
  }, [removed]);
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

  // The set to do next: the hero card's row is picked out, and a barbell's plates are for its weight
  const next = e.sets.findIndex((s) => !s.done);
  const kit = KIT[unit];
  // On the usual bar, up to the biggest plate the Plates sheet was last told to load
  const top = Number(localStorage.getItem(kit.key)) || kit.plates[0];
  const side =
    e.equipment === 'barbell' && next !== -1
      ? plates(
          Number(filled(e, next, opts).weight) || 0,
          kit.bars[0],
          kit.plates.filter((p) => p <= top),
        ).side
      : [];
  // The last PR ticked in this exercise
  const best = e.sets.findLast((s) => s.done && s.pr);

  function remove(j) {
    setRemoved({
      at: j,
      label: setLabel(e.sets, j),
      set: e.sets[j],
      previous: e.previous.slice(j, j + 1),
    });
    onChange((x) => withoutSet(x, j));
  }

  function undo() {
    onChange((x) => withSetAt(x, removed.at, removed.set, removed.previous));
    setRemoved(null);
  }

  return (
    <section className={current ? 'card hero' : 'card'} aria-label={e.name}>
      <div className="exercise-head">
        <h2 className="card-title">{e.name}</h2>
        <div className="head-tools">
          {/* A typed-in workout has no rests to time. The dropdown lies unseen over "Rest 1:30", so
              a tap opens the phone's own picker */}
          {!past && (
            <label className="rest-chip">
              Rest {clock((ownRest(e.id) || restSeconds()) * 1000)}
              <ChevronDown size={14} />
              <select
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
          <MoreMenu
            name={e.name}
            actions={[
              e.equipment === 'barbell' && [
                'Plates',
                // The next set to do, or the last once all are ticked; the sheet takes any weight
                () => {
                  const j = e.sets.findIndex((s) => !s.done);
                  const k = j === -1 ? e.sets.length - 1 : j;
                  onPlates(k >= 0 ? filled(e, k, opts).weight : '');
                },
              ],
              ['Remove exercise', onRemove, true],
            ]}
          />
        </div>
        {sides && (
          <label className="check">
            <input
              type="checkbox"
              checked={!!e.unilateral}
              disabled={anyDone}
              onChange={(ev) => {
                setRemoved(null); // the set it would put back is in the old layout
                onChange((x) => withUnilateral(x, ev.target.checked));
              }}
            />
            Unilateral
          </label>
        )}
      </div>
      {side.length > 0 && (
        <p className="plate-row">
          Each side
          {side.map((p, k) => (
            <span key={k} className={`plate-chip ${PLATE_COLOURS[unit][p] ?? ''}`}>
              {p}
            </span>
          ))}
          <span className="visually-hidden">{unit}</span>
        </p>
      )}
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
          {e.sets.map((s, j) => [
            removed?.at === j && (
              <RemovedRow key="removed" removed={removed} cols={showRir ? 7 : 6} onUndo={undo} />
            ),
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
              now={current && j === next}
              onChange={(patch) => onChange((x) => withSet(x, j, patch))}
              onTick={() => onTick(j)}
              onRemove={e.sets.length > 1 ? () => remove(j) : onRemoveLastSet}
            />,
          ])}
          {removed?.at === e.sets.length && (
            <RemovedRow removed={removed} cols={showRir ? 7 : 6} onUndo={undo} />
          )}
        </tbody>
      </table>
      {best && (
        <p className="best-chip">
          New best:{' '}
          {Number(best.weight) === 0
            ? `${best.reps} reps`
            : `${bodyweight ? '+' : ''}${best.weight} ${unit} for ${best.reps}`}
        </p>
      )}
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
            onClick={() => {
              setRemoved(null); // new rows before its place would put it back in the wrong one
              onChange((x) => withWarmups(x, warmupSets));
            }}
          >
            Warm-up
          </button>
        )}
      </div>
      {noteOpen || e.notes ? (
        // 500 is the API's cap. Opened by + Add a note (no note yet), it takes the focus
        <textarea
          className="exercise-notes"
          rows={1}
          maxLength={500}
          aria-label={`Notes on ${e.name}`}
          placeholder="Add a note"
          autoFocus={!e.notes}
          value={e.notes ?? ''}
          onChange={(ev) => onChange((x) => ({ ...x, notes: ev.target.value }))}
        />
      ) : (
        <button
          className="ghost-btn add-note"
          type="button"
          aria-label={`Add a note on ${e.name}`}
          onClick={() => setNoteOpen(true)}
        >
          + Add a note
        </button>
      )}
    </section>
  );
}

// A set just removed, in its place for 5 seconds. Undo sits at the row's end, where the × was, so
// it's under the finger that slipped; it takes the focus, which the gone × had
function RemovedRow({ removed, cols, onUndo }) {
  return (
    <tr className="set-removed">
      <td colSpan={cols}>
        <div>
          Set {removed.label} removed
          <button
            className="outline-btn"
            type="button"
            aria-label={`Undo removing set ${removed.label}`}
            autoFocus
            onClick={onUndo}
          >
            Undo
          </button>
        </div>
      </td>
    </tr>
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
  now,
  onChange,
  onTick,
  onRemove,
}) {
  // A warm-up the Warm-up button added has an empty one (workout.js withWarmups)
  const had = prev?.reps != null;
  const prevWeight = had ? fromKg(prev.weightKg, unit) : '';
  // As typed, like validSet; a blank box is fine, as ticking fills it from its hint
  const id = useId();
  const max = maxWeight(unit);
  const weightCheck = rangeCheck(
    s.weight,
    0,
    max,
    `Weight must be 0 to ${max.toLocaleString()} ${unit}.`,
  );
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
      <tr className={[s.done && 'done', s.pr && 'pr', now && 'now'].filter(Boolean).join(' ')}>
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
        <td className="reps">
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
            disabled={!s.done && !validSet(ready, unit)}
            onClick={onTick}
          >
            <Check size={18} />
          </button>
        </td>
        <td className="remove-cell">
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
            <FieldError id={`${id}-weight`} shown={weight.shown}>
              {weightCheck.error}
            </FieldError>
            <FieldError id={`${id}-reps`} shown={reps.shown}>
              {repsCheck.error}
            </FieldError>
          </td>
        </tr>
      )}
    </>
  );
}
