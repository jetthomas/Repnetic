import { useEffect, useId, useReducer, useState } from 'react';
import Barbell from './Barbell';
import { clock, ownRest, restSeconds, setOwnRest } from './Draft';
import ErrorMsg from './ErrorMsg';
import FieldError from './FieldError';
import Field from './Field';
import { Check } from './icons';
import MoreMenu, { MenuSheet } from './MoreMenu';
import { decimal, digits, inBox } from './numberInput';
import { isOneSided } from './oneSided';
import { barFor, KIT, sideFor } from './plates';
import PlateSheet from './PlateSheet';
import { repsCheck, setWeightCheck, validSet } from './setLimits';
import { LETTER, SET_TYPES, setLabel, typeName } from './setTypes';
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
  withSetAt,
  withUnilateral,
  withWarmups,
} from './workout';
import { num, PLUS, t } from './text';
import rich from './rich';

// The rests an exercise's menu offers, in seconds; short ones for curls and raises
const REST_CHOICES = [30, 45, 60, 90, 120, 180, 240, 300];

// The exercise open in the workout in progress: Plus's advice, the bar loaded for its next set, and
// one row per set; the less-used actions are in its ⋯ menu. The others are an ExerciseRow each.
// `suggestion` is today's weight from Plus (workout.js), or null. `onChange(change)` applies
// change(exercise) to it; `onTick(j)` ticks or unticks set j, which WorkoutScreen does because it
// also checks for a PR and starts the rest. `onMoveUp`, `onMoveDown` and `onSuperset` are left out
// when there's no exercise that side. `onRemoveLastSet` is the × of its only set, which takes the
// exercise with it, so WorkoutScreen asks first. `onHowTo` shows its steps, or Plus (`plus` false);
// left out when it has none. `onSwap` puts
// another in its place, till a set is ticked. On a bodyweight exercise, `bodyKg` is the workout's
// body weight (null = not known yet), and `onBodyWeight(kg)` saves one typed in. `handle` drags it
// (DragHandle.jsx); none when it's the only exercise
export default function ExerciseCard({
  exercise,
  plus,
  unit,
  showRir,
  past,
  suggestion,
  bodyKg,
  onBodyWeight,
  onHowTo,
  onChange,
  onTick,
  onSuperset,
  onSwap,
  onMoveUp,
  onMoveDown,
  onRemove,
  onRemoveLastSet,
  handle,
}) {
  // The set just removed, which its row offers to put back for 5 seconds
  const [removed, setRemoved] = useState(null);
  // The note box shows once there's a note, or once Add a note is picked in the menu
  const [noteOpen, setNoteOpen] = useState(() => !!exercise.notes);
  const [plating, setPlating] = useState(false); // the Plates sheet is open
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
  // A barbell's warm-ups, from the first working set's weight. None once that set
  // or a warm-up before it is ticked, or when it's no heavier than the bar
  const first = e.sets.findIndex((s) => s.type !== 'warmup');
  const warmupSets =
    e.equipment === 'barbell' && first !== -1 && !e.sets.slice(0, first + 1).some((s) => s.done)
      ? warmups(Number(filled(e, first, opts).weight), barFor(unit), KIT[unit].plates)
      : [];

  // The set to do next. The bar is loaded for it, or for the last once all are ticked
  const next = e.sets.findIndex((s) => !s.done);
  const loaded = filled(e, next === -1 ? e.sets.length - 1 : next, opts).weight;
  const side = sideFor(Number(loaded) || 0, unit, e.plates);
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
            onHowTo && [
              t('exerciseCard.howTo'),
              onHowTo,
              false,
              false,
              !plus && t('exerciseCard.plus'),
            ],
            // A typed-in workout has no rests to time
            !past && <RestPick key="rest" exercise={e} />,
            e.equipment === 'barbell' && [t('exerciseCard.plates'), () => setPlating(true)],
            warmupSets.length > 0 && [
              t('exerciseCard.addWarmUpSets'),
              () => {
                setRemoved(null); // new rows before its place would put it back in the wrong one
                onChange((x) => withWarmups(x, warmupSets));
              },
            ],
            noteOpen || e.notes
              ? [
                  t('exerciseCard.removeNote'),
                  () => {
                    setNoteOpen(false);
                    onChange((x) => ({ ...x, notes: '' }));
                  },
                ]
              : [t('exerciseCard.addANote'), () => setNoteOpen(true)],
            onSuperset && [
              e.withNext ? t('exerciseCard.splitSuperset') : t('exerciseCard.supersetWithNext'),
              onSuperset,
            ],
            onMoveUp && [t('exerciseCard.moveUp'), onMoveUp],
            onMoveDown && [t('exerciseCard.moveDown'), onMoveDown],
            !anyDone && [t('exerciseCard.swapExercise'), onSwap],
            [t('exerciseCard.removeExercise'), onRemove, true],
          ]}
        />
        {handle}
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
            {t('exerciseCard.unilateral')}
          </label>
        )}
      </div>
      {e.equipment === 'barbell' && (
        <div className="barbell-load">
          <Barbell side={side} unit={unit} />
          <p className="row-sub barbell-text">
            {side.length > 0
              ? t('exerciseCard.eachSide', { list: side.map(num).join(' + ') })
              : Number(loaded) > 0
                ? t('exerciseCard.justTheBar')
                : t('exerciseCard.typeAWeightToSee')}
          </p>
          {/* A tap anywhere on the bar is this button's too (index.css) */}
          <button className="link-btn" type="button" onClick={() => setPlating(true)}>
            {t('exerciseCard.changePlates')}
          </button>
          {plating && (
            <PlateSheet
              weight={loaded}
              side={side}
              unit={unit}
              onUse={
                // Every set ticked: only a look, as a ticked set's weight is locked
                next !== -1 &&
                ((weight, plates) =>
                  onChange((x) => ({ ...withSet(x, next, { weight: String(weight) }), plates })))
              }
              onClose={() => setPlating(false)}
            />
          )}
        </div>
      )}
      {bodyweight &&
        (bodyKg != null ? (
          <p className="body-weight">
            <span>
              {rich('exerciseCard.bodyWeight', [<strong />], {
                weight: fromKg(bodyKg, unit),
                unit,
              })}
            </span>{' '}
            <span>{t('exerciseCard.addedWeightGoesIn', { unit })}</span>
          </p>
        ) : (
          <BodyWeightAsk unit={unit} onSave={onBodyWeight} />
        ))}
      {suggestion && (
        <p className="exercise-tip">
          {suggestion.up
            ? t('exerciseCard.tryTodayYouHitEvery', { weight: fromKg(suggestion.kg, unit), unit })
            : t('exerciseCard.stayAtTodayAndAim', { weight: fromKg(suggestion.kg, unit), unit })}
        </p>
      )}
      <table className="set-table">
        <thead>
          <tr>
            <th scope="col">{t('exerciseCard.set')}</th>
            <th scope="col">{t('exerciseCard.previous')}</th>
            <th scope="col">{bodyweight ? PLUS + unit : unit}</th>
            <th scope="col">{t('exerciseCard.reps')}</th>
            {showRir && <th scope="col">{t('exerciseCard.rir')}</th>}
            <th scope="col">
              <span className="visually-hidden">{t('exerciseCard.done')}</span>
            </th>
            <th scope="col">
              <span className="visually-hidden">{t('exerciseCard.remove')}</span>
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
          {Number(best.weight) === 0
            ? t('exerciseCard.newBestReps', { reps: best.reps })
            : t('exerciseCard.newBestFor', {
                plus: bodyweight ? PLUS : '',
                weight: Number(best.weight),
                unit,
                reps: best.reps,
              })}
        </p>
      )}
      {(noteOpen || e.notes) && (
        // 500 is the API's cap. Opened by Add a note (no note yet), it takes the focus
        <textarea
          className="exercise-notes"
          rows={1}
          maxLength={500}
          aria-label={t('exerciseCard.notesOn', { name: e.name })}
          placeholder={t('exerciseCard.addANote')}
          autoFocus={!e.notes}
          // Out from behind the bottom tabs, where a new one can open
          onFocus={(ev) => ev.target.scrollIntoView({ block: 'nearest' })}
          value={e.notes ?? ''}
          onChange={(ev) => onChange((x) => ({ ...x, notes: ev.target.value }))}
        />
      )}
      <button className="add-btn" type="button" onClick={() => onChange(withNewSet)}>
        {t('exerciseCard.addSet')}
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
          {rich(
            'exerciseCard.setRemovedUndo',
            [
              <button
                className="outline-btn"
                type="button"
                aria-label={t('exerciseCard.undoRemovingSet', { label: removed.label })}
                autoFocus
                onClick={onUndo}
              />,
            ],
            { label: removed.label },
          )}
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
              ? t('exerciseCard.done')
              : last
                ? t('exerciseCard.setsLast', {
                    n,
                    last: lastTime(last, isBodyweight(e.equipment), unit),
                  })
                : t('exerciseCard.sets', { n })}
          </span>
          {done > 0 && done < n && (
            <span className="visually-hidden">{t('exerciseCard.done2', { done })}</span>
          )}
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
  const plus = bodyweight && prev.weightKg > 0 ? PLUS : '';
  return `${plus}${num(fromKg(prev.weightKg, unit))}\u00a0× ${prev.reps}`;
}

// "Rest between sets 1:30" in the menu: its own rest, or the default. The dropdown lies unseen over
// the row, so a tap opens the phone's own picker
function RestPick({ exercise: e }) {
  // The rest picked is kept in localStorage (Draft.jsx), so this draws the row again after a pick
  const [, picked] = useReducer((n) => n + 1, 0);
  return (
    <label className="menu-item rest-pick">
      {rich('exerciseCard.restBetweenSets', [<span className="menu-hint" />], {
        time: clock((ownRest(e.id) || restSeconds()) * 1000),
      })}
      <select
        aria-label={t('exerciseCard.restAfter', { name: e.name })}
        value={ownRest(e.id)}
        onChange={(ev) => {
          setOwnRest(e.id, Number(ev.target.value));
          picked();
        }}
      >
        <option value={0}>
          {t('exerciseCard.default', { time: clock(restSeconds() * 1000) })}
        </option>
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
          label={t('exerciseCard.yourBodyWeight', { unit })}
          {...bodyWeightCheck(weight, unit)}
          inputMode="decimal"
          value={inBox(weight)}
          onChange={decimal(setWeight)}
        />
        <button className="outline-btn" type="submit" disabled={loading || !(Number(weight) > 0)}>
          {loading ? t('exerciseCard.saving') : t('exerciseCard.save')}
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
  const checks = { weight: setWeightCheck(s.weight, unit), reps: repsCheck(s.reps) };
  const weight = useFieldError({
    ...checks.weight,
    errorId: `${id}-weight`,
    onChange: decimal((v) => onChange({ weight: v })),
  });
  const reps = useFieldError({
    ...checks.reps,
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
            aria-label={t('exerciseCard.setChangeType', { label, type: typeName(s.type) })}
            aria-haspopup="dialog"
            onClick={() => setMenu(true)}
          >
            {label}
          </button>
          {menu && (
            <MenuSheet
              name={t('exerciseCard.setName', { label })}
              actions={SET_TYPES.map(([type, name]) => [
                name,
                () => onChange({ type }),
                false,
                false,
                type === (s.type ?? null) ? t('exerciseCard.now') : LETTER[type],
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
            aria-label={
              bodyweight
                ? t('exerciseCard.setAddedWeightIn', { label, unit })
                : t('exerciseCard.setWeightIn', { label, unit })
            }
            // What ticking would log: today's target, else last time's, else 0 added
            placeholder={inBox(ready.weight)}
            value={inBox(s.weight)}
            readOnly={s.done}
            {...weight.props}
          />
        </td>
        <td className="reps">
          <input
            inputMode="numeric"
            enterKeyHint="next"
            aria-label={t('exerciseCard.setReps', { label })}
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
              aria-label={t('exerciseCard.setRepsInReserve', { label })}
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
            aria-label={t('exerciseCard.setDone', { label })}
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
            aria-label={t('exerciseCard.removeSet', { label })}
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
              {checks.weight.error}
            </FieldError>
            <FieldError id={`${id}-reps`} shown={reps.shown}>
              {checks.reps.error}
            </FieldError>
          </td>
        </tr>
      )}
    </>
  );
}
