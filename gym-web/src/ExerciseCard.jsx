import { useEffect, useId, useReducer, useState } from 'react';
import Barbell from './Barbell';
import { clock, ownRest, restSeconds, setOwnRest } from './Draft';
import ErrorMsg from './ErrorMsg';
import FieldError from './FieldError';
import Field from './Field';
import { Check } from './icons';
import MoreMenu, { MenuSheet } from './MoreMenu';
import { decimal, digits, rangeCheck } from './numberInput';
import { isOneSided } from './oneSided';
import { KIT, sideFor } from './plates';
import { validSet } from './setLimits';
import { LETTER, SET_TYPES, setLabel, typeName } from './setTypes';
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

// The rests an exercise's menu offers, in seconds; short ones for curls and raises
const REST_CHOICES = [30, 45, 60, 90, 120, 180, 240, 300];

// The exercise open in the workout in progress: Plus's advice, the bar loaded for its next set, and
// one row per set; the less-used actions are in its ⋯ menu. The others are an ExerciseRow each.
// `suggestion` is today's weight from Plus (workout.js), or null. `onChange(change)` applies
// change(exercise) to it; `onTick(j)` ticks or unticks set j, which WorkoutScreen does because it
// also checks for a PR and starts the rest. `onMoveUp`, `onMoveDown` and `onSuperset` are left out
// when there's no exercise that side. `onRemoveLastSet` is the × of its only set, which takes the
// exercise with it, so WorkoutScreen asks first. On a bodyweight exercise, `bodyKg` is the workout's
// body weight (null = not known yet), and `onBodyWeight(kg)` saves one typed in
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
  onSuperset,
  onMoveUp,
  onMoveDown,
  onRemove,
  onRemoveLastSet,
}) {
  // The set just removed, which its row offers to put back for 5 seconds
  const [removed, setRemoved] = useState(null);
  // The note box shows once there's a note, or once Add a note is picked in the menu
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

  // The set to do next. The bar is loaded for it, or for the last once all are ticked
  const next = e.sets.findIndex((s) => !s.done);
  const loaded = filled(e, next === -1 ? e.sets.length - 1 : next, opts).weight;
  const side = sideFor(Number(loaded) || 0, unit);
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
    // Takes the focus when it opens (WorkoutScreen), so a screen reader says its name
    <section id={e.added} className="card hero exercise" aria-label={e.name} tabIndex={-1}>
      <div className="exercise-head">
        <h2 className="section-title">{e.name}</h2>
        <MoreMenu
          name={e.name}
          actions={[
            // A typed-in workout has no rests to time
            !past && <RestPick key="rest" exercise={e} />,
            e.equipment === 'barbell' && ['Plates', () => onPlates(loaded)],
            warmupSets.length > 0 && [
              'Add warm-up sets',
              () => {
                setRemoved(null); // new rows before its place would put it back in the wrong one
                onChange((x) => withWarmups(x, warmupSets));
              },
            ],
            noteOpen || e.notes
              ? [
                  'Remove note',
                  () => {
                    setNoteOpen(false);
                    onChange((x) => ({ ...x, notes: '' }));
                  },
                ]
              : ['Add a note', () => setNoteOpen(true)],
            onSuperset && [e.withNext ? 'Split superset' : 'Superset with next', onSuperset],
            onMoveUp && ['Move up', onMoveUp],
            onMoveDown && ['Move down', onMoveDown],
            ['Remove exercise', onRemove, true],
          ]}
        />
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
      {e.equipment === 'barbell' && (
        <>
          <Barbell side={side} unit={unit} />
          <p className="row-sub barbell-text">
            {side.length > 0
              ? `Each side ${side.join(' + ')}`
              : Number(loaded) > 0
                ? 'Just the bar'
                : 'Type a weight to see the plates'}
          </p>
        </>
      )}
      {bodyweight &&
        (bodyKg != null ? (
          <p className="body-weight">
            <span>
              <strong>
                {fromKg(bodyKg, unit)} {unit}
              </strong>{' '}
              body weight
            </span>{' '}
            <span>Added weight goes in +{unit}</span>
          </p>
        ) : (
          <BodyWeightAsk unit={unit} onSave={onBodyWeight} />
        ))}
      {suggestion && (
        <p className="exercise-tip">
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
              // None in one typed in afterwards: there's no "now" in it
              now={!past && j === next}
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
      {(noteOpen || e.notes) && (
        // 500 is the API's cap. Opened by Add a note (no note yet), it takes the focus
        <textarea
          className="exercise-notes"
          rows={1}
          maxLength={500}
          aria-label={`Notes on ${e.name}`}
          placeholder="Add a note"
          autoFocus={!e.notes}
          // Out from behind the bottom tabs, where a new one can open
          onFocus={(ev) => ev.target.scrollIntoView({ block: 'nearest' })}
          value={e.notes ?? ''}
          onChange={(ev) => onChange((x) => ({ ...x, notes: ev.target.value }))}
        />
      )}
      <button className="add-btn" type="button" onClick={() => onChange(withNewSet)}>
        + Add set
      </button>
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

// An exercise that isn't open: its name, its sets and last time's first, and a mark per set, red once
// it's ticked. A tap opens it
export function ExerciseRow({ exercise: e, unit, onOpen }) {
  const n = e.sets.length;
  const done = e.sets.filter((s) => s.done).length;
  const last = e.previous.find((p) => p.type !== 'warmup' && p.reps != null);
  return (
    <h2 className="exercise-row">
      <button id={e.added} type="button" aria-expanded={false} onClick={onOpen}>
        <span className="exercise-row-text">
          {e.name}{' '}
          <span className="row-sub">
            {n > 0 && done === n
              ? 'Done'
              : `${n} ${n === 1 ? 'set' : 'sets'}${last ? `, last ${lastTime(last, isBodyweight(e.equipment), unit)}` : ''}`}
          </span>
          {done > 0 && done < n && <span className="visually-hidden">, {done} done</span>}
        </span>
        <span className="set-pips" aria-hidden="true">
          {e.sets.map((s, j) => (
            <span key={j} className={s.done ? 'done' : ''} />
          ))}
        </span>
      </button>
    </h2>
  );
}

// "80 × 8" from last time; "+10 × 8" when the 10 was added to the member's body weight
function lastTime(prev, bodyweight, unit) {
  const plus = bodyweight && prev.weightKg > 0 ? '+' : '';
  return `${plus}${fromKg(prev.weightKg, unit)}\u00a0× ${prev.reps}`;
}

// "Rest between sets 1:30" in the menu: its own rest, or the default. The dropdown lies unseen over
// the row, so a tap opens the phone's own picker
function RestPick({ exercise: e }) {
  // The rest picked is kept in localStorage (Draft.jsx), so this draws the row again after a pick
  const [, picked] = useReducer((n) => n + 1, 0);
  return (
    <label className="menu-item rest-pick">
      Rest between sets
      <span className="menu-hint">{clock((ownRest(e.id) || restSeconds()) * 1000)}</span>
      <select
        aria-label={`Rest after ${e.name}`}
        value={ownRest(e.id)}
        onChange={(ev) => {
          setOwnRest(e.id, Number(ev.target.value));
          picked();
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

// One set: its number (a tap opens its type), last time's numbers, the boxes, its tick, and the × that
// removes it. `ready` is what ticking would log (workout.js filled). On a bodyweight exercise the weight box is the added weight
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
  // A warm-up from Add warm-up sets has an empty one (workout.js withWarmups)
  const had = prev?.reps != null;
  const [menu, setMenu] = useState(false);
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
          <button
            className={`set-type ${s.type ?? ''}`}
            type="button"
            aria-label={`Set ${label}: ${typeName(s.type)}. Change type`}
            aria-haspopup="dialog"
            onClick={() => setMenu(true)}
          >
            {label}
          </button>
          {menu && (
            <MenuSheet
              name={`Set ${label}`}
              actions={SET_TYPES.map(([type, name]) => [
                name,
                () => onChange({ type }),
                false,
                false,
                type === (s.type ?? null) ? 'Now' : LETTER[type],
              ])}
              onClose={() => setMenu(false)}
            />
          )}
        </th>
        <td className="prev">{had ? lastTime(prev, bodyweight, unit) : '–'}</td>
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
