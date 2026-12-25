import { Fragment, useId, useState } from 'react';
import { flushSync } from 'react-dom';
import { createRoutine, updateRoutine } from './api';
import ErrorMsg from './ErrorMsg';
import Field from './Field';
import { loadLibrary } from './exerciseCache';
import ExercisePicker from './ExercisePicker';
import { Grip } from './icons';
import MoreMenu from './MoreMenu';
import { decimal, digits, inBox, rangeCheck } from './numberInput';
import { rirShown } from './Draft';
import { routineExercises, setsAndReps } from './routineBody';
import RowErrors from './RowErrors';
import { suggestFor } from './routineSuggestions';
import { setWeightCheck } from './setLimits';
import SupersetLink from './SupersetLink';
import { moveExercise, supersetIds, withoutExercise } from './supersets';
import { weightField, weightUnit } from './units';
import useFieldError from './useFieldError';
import useLoad from './useLoad';
import useReorder from './useReorder';
import useSubmit from './useSubmit';
import { lower, t } from './text';

// Over the suggestions, by the kind of day the routine is (routineSuggestions.js)
const SUGGESTED = {
  push: t('routineEditor.suggestedPush'),
  pull: t('routineEditor.suggestedPull'),
  leg: t('routineEditor.suggestedLeg'),
  upper: t('routineEditor.suggestedUpper'),
  lower: t('routineEditor.suggestedLower'),
  'full body': t('routineEditor.suggestedFullBody'),
};

// The same exercise can be in a routine twice, so each row gets a key of its own, kept as it moves
let rows = 0;
const withKey = (item) => ({ ...item, key: ++rows });

// Makes a routine, or changes `routine`: a name, and exercises in order, each with how many sets
// and the reps, weight and RIR to aim for (blank = no target). RIR shows only with "Show RIR" on;
// a hidden RIR is kept as it was. For a client's routine (ClientRoutines.jsx) `save(body)` sends it to
// them, and `sharedOnly` leaves out the PT's own exercises, which a client can't use. Plus members can
// read how to do an exercise before adding it (`plus`)
export default function RoutineEditor({
  token,
  routine,
  title = routine ? t('routineEditor.editRoutine') : t('routineEditor.newRoutine'),
  save = (body) => (routine ? updateRoutine(token, routine.id, body) : createRoutine(token, body)),
  sharedOnly = false,
  plus = false,
  onSaved,
  onDelete,
  onCancel,
}) {
  const unit = weightUnit();
  const showRir = rirShown();
  const [name, setName] = useState(routine?.name ?? '');
  const [items, setItems] = useState(() =>
    (routine?.exercises ?? []).map((e) =>
      withKey({
        exerciseId: e.exerciseId,
        name: e.name,
        sets: String(e.sets),
        reps: e.reps == null ? '' : String(e.reps),
        ...weightField(e.weightKg, unit), // saved back unchanged unless the weight is edited
        rir: e.rir == null ? '' : String(e.rir),
        withNext: e.supersetWithNext,
      }),
    ),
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
      withKey({
        exerciseId: exercise.id,
        name: exercise.name,
        sets: '3',
        reps: '',
        weight: '',
        rir: '',
      }),
    ]);
  }

  const change = (i, patch) => setItems(items.map((it, k) => (k === i ? { ...it, ...patch } : it)));

  // Where the last one moved is now, for a screen reader
  const [moved, setMoved] = useState('');
  function reorder(next, item) {
    setItems(next);
    const place = next.findIndex((it) => it.key === item.key) + 1;
    setMoved(t('routineEditor.nowAt', { name: item.name, place, count: next.length }));
  }
  const { ref, pickUp, held, className, style, slideTo } = useReorder(items, reorder);
  const supersets = supersetIds(items);

  // From the ⋯ menu, or the arrow keys on the handle, which keeps the focus in its new place
  function move(i, by, control = '.ghost-btn') {
    const next = moveExercise(items, i, by);
    const to = next.findIndex((it) => it.key === items[i].key);
    slideTo(() => {
      flushSync(() => reorder(next, items[i]));
      ref.current.querySelectorAll('.routine-item')[to].querySelector(control).focus();
    });
  }

  function handleSubmit(event) {
    event.preventDefault();
    run(async () => {
      if (items.length === 0) throw new Error(t('routineEditor.addAtLeastOneExercise'));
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
          label={t('routineEditor.name')}
          error={name.trim() ? '' : t('routineEditor.enterANameForThe')}
          required
          maxLength={200}
          placeholder={t('routineEditor.pushDay')}
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        <div ref={ref} className={className} style={style}>
          {items.map((it, i) => (
            <Fragment key={it.key}>
              <RoutineItem
                item={it}
                unit={unit}
                showRir={showRir}
                held={held(i)}
                tied={supersets.filter((id) => id === supersets[i]).length > 1}
                onPickUp={items.length > 1 && pickUp(i)}
                onArrow={(by) => items[i + by] && move(i, by, '.grip')}
                onChange={(patch) => change(i, patch)}
                actions={[
                  i > 0 && [t('routineEditor.moveUp'), () => move(i, -1)],
                  i < items.length - 1 && [t('routineEditor.moveDown'), () => move(i, 1)],
                  [t('routineEditor.remove'), () => setItems(withoutExercise(items, i)), true],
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
        </div>
        <p role="status" className="visually-hidden">
          {moved}
        </p>
        <button className="add-btn" type="button" onClick={() => setPicking(true)}>
          {t('routineEditor.addExercise')}
        </button>
        {suggestions.length > 0 && (
          <>
            <h3 className="group-title">
              {day ? SUGGESTED[day] : t('routineEditor.suggestedNext')}
            </h3>
            <div className="group">
              {suggestions.map(({ exercise, why }) => (
                <button
                  className="row"
                  type="button"
                  key={exercise.id}
                  aria-label={t('routineEditor.addFor', {
                    name: exercise.name,
                    why: lower(why),
                  })}
                  onClick={() => add(exercise)}
                >
                  <span className="row-text">
                    {exercise.name}
                    <span className="row-sub">{why}</span>
                  </span>
                  <span className="suggest-add" aria-hidden="true">
                    {t('routineEditor.add')}
                  </span>
                </button>
              ))}
            </div>
          </>
        )}
        <ErrorMsg>{message}</ErrorMsg>
        <button className="login-btn" type="submit" disabled={loading}>
          {loading
            ? t('routineEditor.saving')
            : routine
              ? t('routineEditor.saveChanges')
              : t('routineEditor.saveRoutine')}
        </button>
        {routine && (
          <button className="link-btn danger" type="button" onClick={onDelete} disabled={loading}>
            {t('routineEditor.deleteRoutine')}
          </button>
        )}
        <button className="link-btn" type="button" onClick={onCancel} disabled={loading}>
          {t('routineEditor.cancel')}
        </button>
      </form>
      {picking && (
        <ExercisePicker
          token={token}
          sharedOnly={sharedOnly}
          howTo={plus && t('routineEditor.addToRoutine')}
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
// too narrow to hold them. The handle beside its name drags it (useReorder.js); `tied`, it's in a superset
function RoutineItem({
  item: it,
  unit,
  showRir,
  held,
  tied,
  onPickUp,
  onArrow,
  onChange,
  actions,
}) {
  const id = useId();
  const checks = {
    ...setsAndReps(it),
    // Blank is no target for these too
    weight: setWeightCheck(it.weight, unit),
    rir: rangeCheck(it.rir, 0, 10, t('routineEditor.rirMustBe0To')),
  };
  const box = (field) => ({ ...checks[field], errorId: `${id}-${field}` });
  const boxes = {
    sets: useFieldError({ ...box('sets'), onChange: digits((sets) => onChange({ sets }), 2) }),
    reps: useFieldError({ ...box('reps'), onChange: digits((reps) => onChange({ reps }), 4) }),
    weight: useFieldError({ ...box('weight'), onChange: decimal((v) => onChange({ weight: v })) }),
    // Its box is only there with Show RIR on
    rir: useFieldError({ ...box('rir'), onChange: digits((rir) => onChange({ rir }), 2) }),
  };
  return (
    <>
      <div className={`row static routine-item${held ? ' held' : ''}`}>
        <span className="row-text">{it.name}</span>
        {tied && (
          <span className="tied" aria-hidden="true">
            {t('supersetLink.superset')}
          </span>
        )}
        {onPickUp && (
          <button
            className="grip"
            type="button"
            aria-label={t('routineEditor.moveName', { name: it.name })}
            onPointerDown={onPickUp}
            onKeyDown={(e) => {
              const by = { ArrowUp: -1, ArrowDown: 1 }[e.key];
              if (!by) return;
              e.preventDefault();
              onArrow(by);
            }}
          >
            <Grip />
          </button>
        )}
        <label className="routine-num">
          {t('routineEditor.sets')}
          <input inputMode="numeric" value={it.sets} {...boxes.sets.props} />
        </label>
        <label className="routine-num">
          {t('routineEditor.reps')}
          <input
            inputMode="numeric"
            placeholder={t('routineEditor.any')}
            value={it.reps}
            {...boxes.reps.props}
          />
        </label>
        <label className="routine-num">
          {unit}
          <input
            inputMode="decimal"
            placeholder={t('routineEditor.any')}
            value={inBox(it.weight)}
            {...boxes.weight.props}
          />
        </label>
        {showRir && (
          <label className="routine-num">
            {t('routineEditor.rir')}
            <input
              inputMode="numeric"
              placeholder={t('routineEditor.any')}
              value={it.rir}
              {...boxes.rir.props}
            />
          </label>
        )}
        <MoreMenu name={it.name} actions={actions} />
      </div>
      <RowErrors id={id} checks={checks} boxes={boxes} className="routine-errors" />
    </>
  );
}
