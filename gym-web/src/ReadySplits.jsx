import { Fragment, useEffect, useId, useState } from 'react';
import { createRoutine } from './api';
import { userIdOf } from './outbox';
import ErrorMsg from './ErrorMsg';
import { keptExercises, loadLibrary } from './exerciseCache';
import { ChevronDown } from './icons';
import { rangeCheck } from './numberInput';
import PlusLock from './PlusLock';
import { routineExercises } from './routineBody';
import Skeleton from './Skeleton';
import { DAYS, EQUIPMENT, GOALS, splitFor } from './splits';
import { weightUnit } from './units';
import useFieldError from './useFieldError';
import useLoad from './useLoad';
import useModal, { focusOnOpen } from './useModal';
import useSubmit from './useSubmit';

// The ready-made plans sheet (splits.js): the member picks a goal, how many days a week they train,
// a split where two fit those days, and gym or bodyweight only; then makes the plan their own (swap an exercise for a substitute, change its sets and reps, or
// take it out), and adds its routines in one tap. Weights and RIR are set later in the routine
// editor. `free` is how many more routines they may keep (Infinity with Plus); a plan that doesn't
// fit asks for Plus instead
export default function ReadySplits({ token, free, onAdded, onClose }) {
  const ref = useModal();
  // The cursor in the plan's first sets box, keyboard up, the sheet scrolled to it.
  // shortcut: the first time on a phone, with no copy kept and the library downloading, there's no
  // box yet, so the cursor stays out (the keyboard can only come up during the tap)
  useEffect(() => focusOnOpen(ref.current, ref.current.querySelector('.plan-num')), [ref]);
  const unit = weightUnit();
  const [goal, setGoal] = useState('muscle');
  const [days, setDays] = useState('2');
  const [split, setSplit] = useState('full-2');
  const [equipment, setEquipment] = useState('gym');
  // The splits that fit those days; another number of days keeps the split if it fits them too
  const splits = DAYS.find(([id]) => id === days)[2];
  const splitId = splits.some(([id]) => id === split) ? split : splits[0][0];
  // The member's changes to the plan on show; another choice above starts that plan afresh
  const [edited, setEdited] = useState(null); // { key, plan }
  const { data: loaded, error } = useLoad(() => loadLibrary(token), [token], 'library');
  // Till the download's in, the copy kept on this phone: the plan is drawn as the sheet opens, so
  // its first box is there for the cursor (just below)
  const [kept] = useState(() => keptExercises(userIdOf(token)));
  const library = loaded ?? kept ?? undefined;
  const { loading, message, run } = useSubmit();
  const key = `${goal} ${splitId} ${equipment}`;
  // Already added when a later one failed: trying again adds only the rest
  const [added, setAdded] = useState([]);
  const plan =
    edited?.key === key
      ? edited.plan
      : library
        ? splitFor(goal, splitId, library, equipment === 'bodyweight')
        : [];
  // A routine whose exercises were all taken out isn't added
  const waiting = (r) => !added.includes(key + r.name);
  const routines = plan.filter((r) => r.exercises.length > 0 && waiting(r));
  const fits = routines.length <= free;
  const addLabel =
    routines.length === 1 ? 'Add this routine' : `Add these ${routines.length} routines`;

  // Changes exercise `i` of routine `r`: `change` is a patch, or null to take it out
  const edit = (r, i, change) =>
    setEdited({
      key,
      plan: plan.map((routine, k) =>
        k !== r
          ? routine
          : {
              ...routine,
              exercises: routine.exercises.flatMap((e, j) =>
                j !== i ? [e] : change ? [{ ...e, ...change }] : [],
              ),
            },
      ),
    });

  function add(event) {
    event.preventDefault();
    run(async () => {
      try {
        // One at a time, in order, so they're listed as the plan shows them
        for (const r of routines) {
          await createRoutine(token, {
            name: r.name,
            exercises: routineExercises(r.exercises, unit),
          });
          setAdded((names) => [...names, key + r.name]);
        }
      } finally {
        onAdded(); // the list shows any that were made before a failure
      }
      onClose();
    });
  }

  const picker = (legend, name, options, value, set) => (
    <fieldset className="field">
      <legend>{legend}</legend>
      <div className="segmented">
        {options.map(([id, label]) => (
          <label key={id}>
            <input
              type="radio"
              name={name}
              value={id}
              checked={value === id}
              onChange={() => set(id)}
            />
            {label}
          </label>
        ))}
      </div>
    </fieldset>
  );

  return (
    <dialog
      ref={ref}
      className="sheet picker plan-sheet"
      aria-labelledby="splits-title"
      onCancel={onClose}
    >
      <form onSubmit={add}>
        <div className="section-head split-head">
          <h2 id="splits-title">Ready-made plans</h2>
          <button className="pill-btn" type="button" onClick={onClose}>
            Close
          </button>
        </div>
        <p>
          Pick your goal, how often you train, and where. Tap an exercise to swap it for a
          substitute.
        </p>
        {picker('Goal', 'split-goal', GOALS, goal, setGoal)}
        {picker('Days a week', 'split-days', DAYS, days, setDays)}
        {splits.length > 1 && picker('Split', 'split-kind', splits, splitId, setSplit)}
        {picker('Equipment', 'split-equipment', EQUIPMENT, equipment, setEquipment)}
        <ErrorMsg>{message || error}</ErrorMsg>
        {library === undefined && !error && <Skeleton lines={2} />}
        {plan.map(
          (r, ri) =>
            waiting(r) && (
              <Fragment key={r.name}>
                <div className="plan-head">
                  <h3 className="group-title">{r.name}</h3>
                  <span className="group-title" aria-hidden="true">
                    Sets × reps
                  </span>
                </div>
                {r.exercises.map((it, i) => (
                  // Keyed by position, as in the routine editor: one exercise can be in twice
                  <PlanRow
                    key={i}
                    item={it}
                    onChange={(patch) => edit(ri, i, patch)}
                    onRemove={() => edit(ri, i, null)}
                  />
                ))}
              </Fragment>
            ),
        )}
        {routines.length > 0 &&
          (fits ? (
            <button className="login-btn" type="submit" disabled={loading}>
              {loading ? 'Adding…' : addLabel}
            </button>
          ) : (
            <>
              <p className="row-sub">
                This plan adds {routines.length} routines, and free members keep 3: delete{' '}
                {routines.length - free} of yours first, or get Plus.
              </p>
              <PlusLock token={token} feature="Keeping more than 3 routines" />
            </>
          ))}
      </form>
    </dialog>
  );
}

// One exercise of the plan, on one light line: its name, which opens its substitutes, then its
// sets × reps, checked as the member types (useFieldError) with any error under the row
function PlanRow({ item: it, onChange, onRemove }) {
  const id = useId();
  // Whole numbers only, up to `max` digits
  const whole = (field, max) => (e) =>
    new RegExp(`^\\d{0,${max}}$`).test(e.target.value) && onChange({ [field]: e.target.value });
  const checks = {
    sets: rangeCheck(it.sets, 1, 20, 'Sets must be 1 to 20.'),
    reps: rangeCheck(it.reps, 1, 1000, 'Reps must be 1 to 1,000.'),
  };
  const boxes = {
    sets: useFieldError({ ...checks.sets, errorId: `${id}-sets`, onChange: whole('sets', 2) }),
    reps: useFieldError({ ...checks.reps, errorId: `${id}-reps`, onChange: whole('reps', 4) }),
  };
  const shown = Object.keys(boxes).filter((field) => boxes[field].shown);
  return (
    <>
      <div className="plan-row">
        <span className="plan-swap">
          <select
            aria-label={`${it.name}, or a substitute`}
            value={it.exerciseId}
            onChange={(e) => {
              const pick = it.options.find((o) => o.id === Number(e.target.value));
              onChange({ exerciseId: pick.id, name: pick.name });
            }}
          >
            {it.options.map((o) => (
              <option key={o.id} value={o.id}>
                {o.name}
              </option>
            ))}
          </select>
          <ChevronDown size={16} />
        </span>
        <span className="plan-numbers">
          <input
            className="plan-num"
            inputMode="numeric"
            aria-label={`${it.name} sets`}
            value={it.sets}
            {...boxes.sets.props}
          />
          <span aria-hidden="true">×</span>
          <input
            className="plan-num"
            inputMode="numeric"
            aria-label={`${it.name} reps`}
            value={it.reps}
            {...boxes.reps.props}
          />
        </span>
        <button
          className="remove-set"
          type="button"
          aria-label={`Remove ${it.name}`}
          onClick={onRemove}
        >
          ×
        </button>
      </div>
      {shown.length > 0 && (
        <div className="plan-errors">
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
