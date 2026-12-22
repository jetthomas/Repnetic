import { Fragment, useId, useState } from 'react';
import { flushSync } from 'react-dom';
import { createRoutine, updateRoutine } from './api';
import ErrorMsg from './ErrorMsg';
import Field from './Field';
import { loadLibrary } from './exerciseCache';
import ExercisePicker from './ExercisePicker';
import MoreMenu from './MoreMenu';
import { decimal, rangeCheck } from './numberInput';
import { rirShown } from './Draft';
import { routineExercises } from './routineBody';
import { suggestFor } from './routineSuggestions';
import SupersetLink from './SupersetLink';
import { moveExercise, withoutExercise } from './supersets';
import { maxWeight, weightField, weightUnit } from './units';
import useFieldError from './useFieldError';
import useLoad from './useLoad';
import useSubmit from './useSubmit';

// "Suggested for an upper body day": the kinds of day whose name needs more than "a" before it
const DAY_NAMES = { upper: 'an upper body', lower: 'a lower body', 'full body': 'a full body' };

// Makes a routine, or changes `routine`: a name, and exercises in order, each with how many sets
// and the reps, weight and RIR to aim for (blank = no target). RIR shows only with "Show RIR" on;
// a hidden RIR is kept as it was. For a client's routine (ClientRoutines.jsx) `save(body)` sends it to
// them, and `sharedOnly` leaves out the PT's own exercises, which a client can't use
export default function RoutineEditor({
  token,
  routine,
  title = routine ? 'Edit routine' : 'New routine',
  save = (body) => (routine ? updateRoutine(token, routine.id, body) : createRoutine(token, body)),
  sharedOnly = false,
  onSaved,
  onDelete,
  onCancel,
}) {
  const unit = weightUnit();
  const showRir = rirShown();
  const [name, setName] = useState(routine?.name ?? '');
  const [items, setItems] = useState(() =>
    (routine?.exercises ?? []).map((e) => ({
      exerciseId: e.exerciseId,
      name: e.name,
      sets: String(e.sets),
      reps: e.reps == null ? '' : String(e.reps),
      ...weightField(e.weightKg, unit), // saved back unchanged unless the weight is edited
      rir: e.rir == null ? '' : String(e.rir),
      withNext: e.supersetWithNext,
    })),
  );
  const [picking, setPicking] = useState(false);
  const { loading, message, run } = useSubmit();
  // The library, for what to suggest next (routineSuggestions.js); none without it, quietly
  const { data: library } = useLoad(() => loadLibrary(token), [token], 'library');
  const { day, suggestions } = library
    ? suggestFor(
        items.map((it) => it.exerciseId),
        sharedOnly ? library.filter((e) => !e.mine) : library,
        name,
      )
    : { suggestions: [] };

  function add(exercise) {
    setItems([
      ...items,
      { exerciseId: exercise.id, name: exercise.name, sets: '3', reps: '', weight: '', rir: '' },
    ]);
  }

  const change = (i, patch) => setItems(items.map((it, k) => (k === i ? { ...it, ...patch } : it)));

  function move(i, by) {
    flushSync(() => setItems(moveExercise(items, i, by)));
    // Back to the ⋯ of the one moved, in its new place
    document.querySelectorAll('.routine-item .ghost-btn')[i + by]?.focus();
  }

  function handleSubmit(event) {
    event.preventDefault();
    run(async () => {
      if (items.length === 0) throw new Error('Add at least one exercise.');
      await save({ name, exercises: routineExercises(items, unit) });
      onSaved();
    });
  }

  return (
    <section className="card" aria-labelledby="routine-title">
      <form onSubmit={handleSubmit}>
        <h2 id="routine-title" className="section-title">
          {title}
        </h2>
        <Field
          id="routine-name"
          className="field routine-name"
          label="Name"
          error={name.trim() ? '' : 'Enter a name for the routine.'}
          required
          maxLength={200}
          placeholder="Push day"
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        {items.map((it, i) => (
          // The same exercise can be in a routine twice, so rows are keyed by position
          <Fragment key={i}>
            <RoutineItem
              item={it}
              unit={unit}
              showRir={showRir}
              onChange={(patch) => change(i, patch)}
              actions={[
                i > 0 && ['Move up', () => move(i, -1)],
                i < items.length - 1 && ['Move down', () => move(i, 1)],
                ['Remove', () => setItems(withoutExercise(items, i)), true],
              ]}
            />
            {i < items.length - 1 && (
              <SupersetLink
                on={!!it.withNext}
                first={it.name}
                second={items[i + 1].name}
                onChange={(on) => change(i, { withNext: on })}
              />
            )}
          </Fragment>
        ))}
        <button className="add-btn" type="button" onClick={() => setPicking(true)}>
          + Add exercise
        </button>
        {suggestions.length > 0 && (
          <>
            <h3 className="group-title">
              {day ? `Suggested for ${DAY_NAMES[day] ?? `a ${day}`} day` : 'Suggested next'}
            </h3>
            <div className="group">
              {suggestions.map(({ exercise, why }) => (
                <button
                  className="row"
                  type="button"
                  key={exercise.id}
                  aria-label={`Add ${exercise.name}, for ${why.toLowerCase()}`}
                  onClick={() => add(exercise)}
                >
                  <span className="row-text">
                    {exercise.name}
                    <span className="row-sub">{why}</span>
                  </span>
                  <span className="suggest-add" aria-hidden="true">
                    + Add
                  </span>
                </button>
              ))}
            </div>
          </>
        )}
        <ErrorMsg>{message}</ErrorMsg>
        <button className="login-btn" type="submit" disabled={loading}>
          {loading ? 'Saving…' : routine ? 'Save changes' : 'Save routine'}
        </button>
        {routine && (
          <button className="link-btn danger" type="button" onClick={onDelete} disabled={loading}>
            Delete routine
          </button>
        )}
        <button className="link-btn" type="button" onClick={onCancel} disabled={loading}>
          Cancel
        </button>
      </form>
      {picking && (
        <ExercisePicker
          token={token}
          sharedOnly={sharedOnly}
          onPick={(e) => {
            add(e);
            setPicking(false);
          }}
          onClose={() => setPicking(false)}
        />
      )}
    </section>
  );
}

// One exercise in the routine: its sets and the reps, weight and RIR to aim for, each checked against
// the API's limits as the member types (useFieldError). Errors go in a line under the row, which is
// too narrow to hold them
function RoutineItem({ item: it, unit, showRir, onChange, actions }) {
  const id = useId();
  // Whole numbers only, up to `max` digits
  const digits = (field, max) => (e) =>
    new RegExp(`^\\d{0,${max}}$`).test(e.target.value) && onChange({ [field]: e.target.value });
  const max = maxWeight(unit);
  const checks = {
    // Blank sets save as 1, and blank reps, weight and RIR as no target
    sets: rangeCheck(it.sets, 1, 20, 'Sets must be 1 to 20.'),
    reps: rangeCheck(it.reps, 1, 1000, 'Reps must be 1 to 1,000.'),
    weight: rangeCheck(it.weight, 0, max, `Weight must be 0 to ${max.toLocaleString()} ${unit}.`),
    rir: rangeCheck(it.rir, 0, 10, 'RIR must be 0 to 10.'),
  };
  const box = (field) => ({ ...checks[field], errorId: `${id}-${field}` });
  const boxes = {
    sets: useFieldError({ ...box('sets'), onChange: digits('sets', 2) }),
    reps: useFieldError({ ...box('reps'), onChange: digits('reps', 4) }),
    weight: useFieldError({ ...box('weight'), onChange: decimal((v) => onChange({ weight: v })) }),
    // Its box is only there with Show RIR on
    rir: useFieldError({ ...box('rir'), onChange: digits('rir', 2) }),
  };
  const shown = Object.keys(boxes).filter((field) => boxes[field].shown);
  return (
    <>
      <div className="row static routine-item">
        <span className="row-text">{it.name}</span>
        <label className="routine-num">
          Sets
          <input inputMode="numeric" value={it.sets} {...boxes.sets.props} />
        </label>
        <label className="routine-num">
          Reps
          <input inputMode="numeric" placeholder="any" value={it.reps} {...boxes.reps.props} />
        </label>
        <label className="routine-num">
          {unit}
          <input inputMode="decimal" placeholder="any" value={it.weight} {...boxes.weight.props} />
        </label>
        {showRir && (
          <label className="routine-num">
            RIR
            <input inputMode="numeric" placeholder="any" value={it.rir} {...boxes.rir.props} />
          </label>
        )}
        <MoreMenu name={it.name} actions={actions} />
      </div>
      {shown.length > 0 && (
        <div className="routine-errors">
          {shown.map((field) => (
            <p key={field} id={`${id}-${field}`} className="field-error">
              {checks[field].error}
            </p>
          ))}
        </div>
      )}
    </>
  );
}
