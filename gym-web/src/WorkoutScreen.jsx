import { Fragment, useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { createWorkout, getWeights, getWorkouts, logWeight, updateWorkout } from './api';
import ConfirmDialog from './ConfirmDialog';
import DragHandle from './DragHandle';
import {
  clearDraft,
  clock,
  editDraft,
  lastAndBest,
  loadDraft,
  newDraft,
  newPastDraft,
  ownRest,
  restSeconds,
  rirShown,
  saveDraft,
  toLocalInput,
  workoutName,
} from './Draft';
import { discardDraft, draftChanged, onDraftReplaced, useDraftNews } from './draftSync';
import ErrorMsg from './ErrorMsg';
import ExerciseCard, { ExerciseRow } from './ExerciseCard';
import { loadLibrary } from './exerciseCache';
import ExercisePicker from './ExercisePicker';
import HowTo from './HowTo';
import { Play } from './icons';
import PlateSheet from './PlateSheet';
import Odometer from './Odometer';
import { flush, queue, userIdOf, withSaveId } from './outbox';
import { isPr } from './progression';
import RestBar from './RestBar';
import { cancelRestEnd, keepAwake, restBuzz, scheduleRestEnd, tickBuzz } from './restAlert';
import RoutineList from './RoutineList';
import { standInsFor } from './splits';
import { moveExercise, withoutExercise } from './supersets';
import SwapSheet from './SwapSheet';
import { setKg, weightUnit } from './units';
import UpgradeDialog from './UpgradeDialog';
import useBackView from './useBackView';
import useLoad from './useLoad';
import useReorder from './useReorder';
import useSubmit from './useSubmit';
import { dayKey } from './week';
import { weightOn } from './weighIn';
import WorkoutRow from './WorkoutRow';
import {
  filled,
  isBodyweight,
  newSet,
  openAfter,
  pair,
  suggestionFor,
  toWorkout,
  withSet,
} from './workout';
import WorkoutDetail from './WorkoutDetail';
import { num, PLUS, t, TIMES } from './text';

// The earliest a workout can be: the API refuses any before 1970 (check_workout in workouts.rs)
const OLDEST = Date.UTC(1970, 0, 1);

// The workout in progress: the exercise being done is open, one row per set; the others a row each.
// With no draft it waits for Start, or starts one from a routine. `start` begins at once: true for
// an empty workout (the dashboard's Start), or a draft already laid out ("Do this again").
// `saved` opens a finished workout for editing instead; saving replaces it on the server
export default function WorkoutScreen({ token, plus, start, saved, onDone }) {
  const userId = userIdOf(token);
  const [draft, setDraft] = useState(() =>
    saved
      ? editDraft(saved, weightUnit())
      : (loadDraft(userId) ?? (start === true ? newDraft() : (start ?? null))),
  );
  const saving = useSubmit();
  const [now, setNow] = useState(() => Date.now());
  // The rest running: when it began (the ring is full there) and when it ends, in ms; 0 = not resting.
  // Kept with the draft, so a look at another tab or a reload doesn't lose it
  const { from: restFrom, ends: restEnds } = draft?.rest ?? { from: 0, ends: 0 };
  const setRest = (rest) => setDraft((d) => ({ ...d, rest }));
  const [picking, setPicking] = useState(false);
  const [discarding, setDiscarding] = useState(false);
  const [message, setMessage] = useState('');
  const [plateWeight, setPlateWeight] = useState(null);
  const [howTo, setHowTo] = useState(null); // the exercise whose steps are open, from the library
  // { exercise, standIns }: the one being swapped for another; no standIns = pick from the whole library
  const [swapping, setSwapping] = useState(null);
  const [confirmingFinish, setConfirmingFinish] = useState(false);
  const showRir = rirShown();
  // { index, lastSet }: the exercise waiting for a yes to remove it; lastSet when it was to
  // remove its only set
  const [removing, setRemoving] = useState(null);
  // The exercise open, by its `added`: the one picked, or the one a tick moved on to. null = the first
  // with a set still to tick
  const [openId, setOpenId] = useState(null);
  const [prNote, setPrNote] = useState(null); // { text, at }: the last PR, shown for a few seconds
  // The id of a past workout opened from Recent workouts, and that workout open for editing. In
  // history, so Back returns to the list
  const [viewing, setViewing, closeViewing] = useBackView('recent', null);
  const [editId, setEditId, closeEditing] = useBackView('recentEdit', null); // as on the dashboard
  const [editing, setEditing] = useState(null);
  // Recent workouts, with no workout in progress; loads again on coming back to the list.
  // Offline it fails and the section is left out, so starting a workout still works
  const listing = !draft && !viewing;
  const { data: recent, error: recentError } = useLoad(
    () => (listing ? getWorkouts(token) : null),
    [token, listing],
    'recent',
  );
  // For the ⋯ menu: which exercises have steps (How to), and what can stand in for one (Swap exercise).
  // Extra: without it there's no How to, Swap opens the picker, and the workout goes on
  const inWorkout = !!draft;
  const { data: library } = useLoad(
    () => (inWorkout ? loadLibrary(token).catch(() => {}) : null),
    [token, inWorkout],
    'library',
  );

  useEffect(() => {
    // An edit lives only on this screen, so it never replaces a workout in progress
    if (draft && !draft.editingId) {
      draftChanged(saveDraft(userId, draft));
    }
  }, [userId, draft]);

  // Changed or ended on another device. Not under a past workout open here, or being edited: the one
  // in progress opens from Start then (begin)
  const { toast, phoneFull } = useDraftNews();
  useEffect(() => {
    if (saved || (!draft && (viewing || editId))) return;
    return onDraftReplaced(() => {
      const next = loadDraft(userId);
      setRemoving(null); // it goes by place in the list, which may have changed
      setSwapping(null); // its exercise may be gone, or have a set ticked now
      if (next) setDraft(next);
      else if (draft) onDone();
    });
  });
  const begin = (next) => setDraft(loadDraft(userId) ?? next);

  // One tick a second drives both the workout clock and the rest countdown
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  // The phone locked in a pocket: the phone app's notification says when the rest is over
  useEffect(() => {
    if (restEnds > Date.now()) scheduleRestEnd(restEnds);
    else cancelRestEnd();
  }, [restEnds]);

  // The app open: a buzz as the rest runs out (not when it's skipped, which sets restEnds to 0)
  const resting = restEnds > now;
  const wasResting = useRef(false);
  useEffect(() => {
    if (wasResting.current && !resting && restEnds) restBuzz();
    wasResting.current = resting;
  }, [resting, restEnds]);

  // The website can't alert a locked phone, so the screen stays on while a rest runs
  useEffect(() => {
    if (resting) return keepAwake();
  }, [resting]);

  // A bodyweight exercise counts the member's body weight: their latest weigh-in by the workout's own
  // day, so one from months ago isn't given today's. With none (or no signal) its card asks for it. A
  // weight typed in before this arrives is kept
  const needsBody =
    !!draft?.exercises.some((e) => isBodyweight(e.equipment)) && draft.bodyKg == null;
  const startedAt = draft?.startedAt;
  useEffect(() => {
    if (!needsBody) return;
    getWeights(token)
      .then((weights) =>
        setDraft((d) => {
          if (!d || d.bodyKg != null) return d;
          const kg = weightOn(weights, dayKey(new Date(d.startedAt)));
          return kg ? { ...d, bodyKg: kg } : d;
        }),
      )
      .catch(() => {});
  }, [needsBody, token, startedAt]);

  const exercises = draft?.exercises ?? [];
  const openNow =
    exercises.find((e) => e.added === openId) ??
    exercises.find((e) => e.sets.some((s) => !s.done)) ??
    exercises[0];
  // Where an exercise went when it was moved, for a screen reader
  const [moved, setMoved] = useState('');
  const { ref, pickUp, lifted, held, tied, style, slideTo } = useReorder(exercises, reorder);
  function reorder(next, { added, name }) {
    setDraft((d) => ({ ...d, exercises: next }));
    setOpenId(openNow.added); // moving another past it doesn't close it
    const place = next.findIndex((e) => e.added === added) + 1;
    setMoved(t('routineEditor.nowAt', { name, place, count: next.length }));
  }

  if (!draft) {
    // As on the dashboard: Save or Cancel goes back to the workout it came from
    if (editId && editing?.id === editId) {
      const done = () => {
        setEditing(null);
        closeEditing();
      };
      return <WorkoutScreen token={token} plus={plus} saved={editing} onDone={done} />;
    }
    if (viewing) {
      return (
        <WorkoutDetail
          token={token}
          plus={plus}
          id={viewing}
          onBack={closeViewing}
          onEdit={(workout) => {
            setEditing(workout);
            setEditId(workout.id);
          }}
          onRepeat={(next) => {
            // The workout's step in history becomes the new one's: the list is behind it
            setViewing(null, { replace: true });
            setDraft(next);
          }}
        />
      );
    }
    return (
      <main className="admin-content workout">
        {/* Straight to starting: an empty workout here, a routine below */}
        <div className="page-head">
          <h1 className="page-title">{t('workoutScreen.workout')}</h1>
          <div className="head-actions">
            <button className="pill-btn filled red" type="button" onClick={() => begin(newDraft())}>
              <Play size={16} />
              {t('workoutScreen.startWorkout')}
            </button>
            <button className="ghost-btn" type="button" onClick={() => begin(newPastDraft())}>
              {t('workoutScreen.logAPastWorkout')}
            </button>
          </div>
        </div>
        {/* Offline mode has no token: routines can't load, so leave them out */}
        {token && <RoutineList token={token} plus={plus} onStart={begin} />}
        {!recentError && recent?.length > 0 && (
          <section className="card" aria-labelledby="recent-title">
            <div className="section-head">
              <h2 id="recent-title" className="section-title">
                {t('workoutScreen.recentWorkouts')}
              </h2>
            </div>
            <div className="list">
              {recent.slice(0, 5).map((w) => (
                <WorkoutRow key={w.id} workout={w} onClick={() => setViewing(w.id)} />
              ))}
            </div>
          </section>
        )}
      </main>
    );
  }

  const unit = draft.unit;

  // What ExerciseCard and tick() need to work out a set's numbers (workout.js)
  const optsFor = (e) => ({
    unit,
    showRir,
    suggestion: suggestionFor(e, { plus, past: draft.past, unit }),
  });

  function changeExercise(i, change) {
    // Stays open: with its last unticked set ticked or removed, it isn't the first with one left
    setOpenId(draft.exercises[i].added);
    setDraft((d) => ({ ...d, exercises: d.exercises.map((e, k) => (k === i ? change(e) : e)) }));
  }

  // Opens an exercise and closes the one that was, which moves the page: so it's brought into view,
  // and takes the focus the tapped row or tick had
  function openExercise(added) {
    flushSync(() => setOpenId(added));
    const card = document.getElementById(added);
    card.focus({ preventScroll: true });
    card.scrollIntoView({ block: 'nearest' });
  }

  // An exercise from the library as it goes into the workout. `added` finds it again, wherever it is by
  // the time last time's sets are in (the same exercise can be in twice)
  const fresh = ({ id, name, equipment }, sets) => ({
    added: crypto.randomUUID(),
    id,
    name,
    equipment,
    previous: [],
    best: null, // no PRs until the bests are in (isPr)
    bestReps: null,
    sets,
  });

  // Last time's sets and the bests for one just put in, which shows at once without them: on weak
  // signal they take up to 4 s, and an exercise that hadn't appeared yet got added twice. No history
  // (or no signal) just means an empty "previous" column and no PRs
  async function fillIn({ added, id, sets, from }) {
    const { previous: last, best, bestReps, next } = await lastAndBest(token, id);
    // Swapped in, it keeps the workout's number of sets, none of them warm-ups. Added, it's laid out
    // like last time: as many rows, warm-ups where they were
    const previous = from ? last.filter((p) => p.type !== 'warmup') : last;
    const unilateral = previous.some((p) => p.side);
    const rows = from
      ? unilateral
        ? sets.flatMap(pair)
        : sets
      : previous.map((p) => ({ ...newSet(), side: p.side, type: p.type }));
    setDraft((d) => ({
      ...d,
      exercises: d.exercises.map((e) =>
        e.added !== added
          ? e
          : {
              ...e,
              previous,
              best,
              bestReps,
              next,
              // Unless the member has already started on the empty rows
              ...(previous.length &&
                JSON.stringify(e.sets) === JSON.stringify(sets) && { unilateral, sets: rows }),
            },
      ),
    }));
  }

  function addExercise(exercise) {
    setPicking(false);
    const e = fresh(exercise, [newSet()]);
    setDraft((d) => ({ ...d, exercises: [...d.exercises, e] }));
    openExercise(e.added);
    fillIn(e);
  }

  // Another exercise in the place of the one being swapped, in its superset and with as many sets (a
  // left and right pair is one, a warm-up none). It's a new one, with its own `added`: sets of the old
  // one ticked on another device meanwhile stay with the old one (merge in draftSync.js)
  function swapTo(exercise) {
    const old = swapping.exercise;
    const count = old.sets.filter((s) => s.type !== 'warmup' && s.side !== 'R').length || 1;
    const e = {
      ...fresh(exercise, Array.from({ length: count }, newSet)),
      withNext: old.withNext,
      from: old.from ?? old.id, // to swap back to (standInsFor)
    };
    setSwapping(null);
    setDraft((d) => ({
      ...d,
      exercises: d.exercises.map((x) => (x.added === old.added ? e : x)),
    }));
    openExercise(e.added);
    fillIn(e);
  }

  // Typed in on a bodyweight exercise's card: saved as today's weigh-in, then used in this workout. A
  // past workout's is from back then, so it's no weigh-in for today
  async function saveBodyWeight(kg) {
    if (!draft.past) await logWeight(token, dayKey(new Date()), kg);
    setDraft((d) => ({ ...d, bodyKg: kg }));
  }

  // A set as the PR check takes it: kg (exact, whatever unit shows it, plus the body weight on a
  // bodyweight exercise) and reps as numbers
  const asNumbers = (s, e) => ({
    kg: setKg(s, unit) + (isBodyweight(e.equipment) ? (draft.bodyKg ?? 0) : 0),
    reps: Number(s.reps),
  });

  // `at`: when it was tapped, read in the click handler (a render must not read the clock)
  function tick(i, j, at) {
    const exercise = draft.exercises[i];
    const changeSet = (patch) => changeExercise(i, (e) => withSet(e, j, patch));
    if (exercise.sets[j].done) {
      changeSet({ done: false, pr: false });
      return;
    }
    const set = filled(exercise, j, optsFor(exercise));
    const ticked = draft.exercises.map((e, k) => (k === i ? withSet(e, j, { done: true }) : e));
    // A warm-up never counts, as the set ticked or as one to beat (isPr in progression.js)
    const others = exercise.sets
      .filter((s, k) => k !== j && s.done && s.type !== 'warmup')
      .map((s) => asNumbers(s, exercise));
    const pr =
      exercise.sets[j].type !== 'warmup' &&
      isPr(asNumbers(set, exercise), others, exercise.best, exercise.bestReps);
    // doneAt: the workout's length runs to its last ticked set, not to when Finish is tapped
    changeSet({ ...set, done: true, doneAt: at, pr });
    tickBuzz(pr);
    if (pr) {
      // A pull-up's PR is its reps; "0 kg × 12" would read oddly. Added weight on one reads "+20 kg"
      const plus = isBodyweight(exercise.equipment) ? PLUS : '';
      const what =
        setKg(set, unit) === 0
          ? t('workoutScreen.reps', { reps: set.reps })
          : `${plus}${num(Number(set.weight))} ${unit} ${TIMES} ${set.reps}`;
      setPrNote({ text: t('workoutScreen.newPr', { name: exercise.name, what }), at });
    }
    // A workout typed in afterwards has no rests to time. In a superset, the rest comes after its
    // last exercise: straight on to the next one until then. The exercise's own rest, else the default
    if (!draft.past && !exercise.withNext)
      setRest({ from: at, ends: at + (ownRest(exercise.id) || restSeconds()) * 1000 });
    const next = openAfter(ticked, i, j);
    if (next !== i) openExercise(draft.exercises[next].added);
  }

  // From the ⋯ menu, or the arrow keys on the handle, which keeps the focus in its new place
  function move(i, by, control = '.exercise-head .ghost-btn') {
    const e = draft.exercises[i];
    slideTo(() => {
      flushSync(() => reorder(moveExercise(draft.exercises, i, by), e));
      // Cards are tall, so the one moved can land off the screen: follow it
      const card = document.getElementById(e.added);
      card.closest('.workout-item').querySelector(control).focus({ preventScroll: true });
      card.scrollIntoView({ block: 'nearest' });
    });
  }

  function removeExercise(i) {
    setDraft({ ...draft, exercises: withoutExercise(draft.exercises, i) });
  }

  const unticked = draft.exercises
    .flatMap((e) => e.sets)
    .filter((s) => !s.done && (s.weight !== '' || s.reps !== '')).length;

  function finish(checked = false) {
    // Typed but not ticked sets would be lost, so ask first, whether or not others are ticked
    if (unticked > 0 && !checked) {
      setConfirmingFinish(true);
      return;
    }
    const workout = toWorkout(draft, unit);
    if (workout.exercises.length === 0) {
      setMessage(t('workoutScreen.tickAtLeastOneSet'));
      return;
    }
    if (draft.editingId) {
      // Straight to the server, not the outbox: it changes a saved workout, so it needs signal
      saving.run(async () => {
        await updateWorkout(token, draft.editingId, workout);
        onDone();
      });
      return;
    }
    const finished = { clientId: draft.clientId, ...workout };
    const leave = () => {
      cancelRestEnd();
      clearDraft(userId);
      flush(token);
      onDone();
    };
    try {
      // The draft goes along, so if the server refuses this the member can reopen it and fix it
      queue(token, finished, draft);
    } catch {
      // The phone is full, so it can't wait there: straight to the server, and left only once it's saved
      return saving.run(async () => {
        await createWorkout(token, withSaveId(finished));
        leave();
      });
    }
    leave();
  }

  const rest = restEnds - now;
  // The last thing worth saying: a new PR, or the rest running out. Shown for a few seconds
  const rested = restEnds > 0 && rest <= 0 && !(prNote?.at > restEnds) && !(toast?.at > restEnds);
  const latest = toast?.at > (prNote?.at ?? 0) ? toast : prNote;
  const note = rested ? { text: t('workoutScreen.restOverTimeForYour'), at: restEnds } : latest;
  const sets = draft.exercises.flatMap((e) => e.sets);
  const done = sets.filter((s) => s.done).length;
  // In offline mode there's no signal to load them with. `plus` is undefined until it's known
  const steps =
    token && plus !== undefined && library?.find((e) => e.id === openNow?.id && e.howTo);

  return (
    <>
      <main className="admin-content workout">
        <div className="page-head workout-head">
          {/* The name is a box to type in, so the page's heading, the same name, is for screen readers */}
          <h1 className="visually-hidden">{draft.name || t('workoutScreen.workoutInProgress')}</h1>
          <div>
            <input
              className="page-title workout-name"
              aria-label={t('workoutScreen.workoutName')}
              maxLength={200}
              value={draft.name}
              onChange={(e) => setDraft({ ...draft, name: e.target.value })}
            />
          </div>
          {!draft.past && (
            <div
              className="page-title workout-clock"
              role="timer"
              aria-label={t('workoutScreen.workoutTime')}
            >
              <Odometer text={clock(now - draft.startedAt)} />
            </div>
          )}
        </div>
        {!draft.past && sets.length > 0 && (
          <div className="workout-progress">
            <span className="workout-bar" aria-hidden="true">
              <span style={{ width: `${(done / sets.length) * 100}%` }} />
            </span>
            <span className="row-sub">
              {t('workoutScreen.ofSetsDone', { n: sets.length, done })}
            </span>
          </div>
        )}
        <ErrorMsg>{phoneFull && !draft.editingId && t('workoutScreen.phoneIsFull')}</ErrorMsg>
        {/* Typed in afterwards, or a saved one being edited: when it was and how long, not a clock */}
        {draft.past && (
          <div className="field-pair">
            <div className="field past-when">
              <label htmlFor="past-date">{t('workoutScreen.when')}</label>
              <input
                id="past-date"
                type="datetime-local"
                min={toLocalInput(OLDEST)}
                max={toLocalInput(now)}
                value={toLocalInput(draft.startedAt)}
                onChange={(e) => {
                  if (!e.target.value) return;
                  // min and max only limit the picker: a typed future date becomes now, and a
                  // typo'd year (0202) the first day of 1970
                  const typed = new Date(e.target.value).getTime();
                  const startedAt = Math.max(OLDEST, Math.min(typed, Date.now()));
                  // A name still the default follows the date: "Thursday workout" for a Thursday
                  const name =
                    draft.name === workoutName(draft.startedAt)
                      ? workoutName(startedAt)
                      : draft.name;
                  // The body weight goes by the date too, except in a saved workout, which has its own
                  const bodyKg = draft.editingId ? draft.bodyKg : null;
                  setDraft({ ...draft, startedAt, name, bodyKg });
                }}
              />
            </div>
            <div className="field">
              <label htmlFor="past-minutes">{t('workoutScreen.minutes')}</label>
              <input
                id="past-minutes"
                inputMode="numeric"
                value={draft.minutes}
                onChange={(e) =>
                  /^\d{0,4}$/.test(e.target.value) &&
                  setDraft({ ...draft, minutes: e.target.value })
                }
              />
            </div>
          </div>
        )}

        {draft.exercises.length > 0 && (
          <div
            ref={ref}
            className={`workout-list${lifted ? ' lifted' : ''}`}
            style={{ ...style, '--rows': draft.exercises.length }}
          >
            {draft.exercises.map((e, i) => {
              const handle = draft.exercises.length > 1 && (
                <DragHandle
                  name={e.name}
                  onPickUp={pickUp(i)}
                  onArrow={(by) => draft.exercises[i + by] && move(i, by, '.grip')}
                />
              );
              return (
                // Keyed by its own id, as the same one can be in twice. Not by place: removing an exercise
                // would hand its card, and a set's pending Undo, to the one after it
                <Fragment key={e.added}>
                  <div className={`workout-item${held(i) ? ' held' : ''}`}>
                    {e === openNow ? (
                      <ExerciseCard
                        exercise={e}
                        plus={plus}
                        unit={unit}
                        showRir={showRir}
                        past={draft.past}
                        suggestion={optsFor(e).suggestion}
                        bodyKg={draft.bodyKg}
                        onBodyWeight={saveBodyWeight}
                        onHowTo={steps && (() => setHowTo(steps))}
                        onChange={(change) => changeExercise(i, change)}
                        onTick={(j) => tick(i, j, Date.now())}
                        onPlates={setPlateWeight}
                        onSuperset={
                          i < draft.exercises.length - 1 &&
                          (() => changeExercise(i, (x) => ({ ...x, withNext: !x.withNext })))
                        }
                        onSwap={() =>
                          setSwapping({ exercise: e, standIns: standInsFor(e, library ?? []) })
                        }
                        onMoveUp={i > 0 && (() => move(i, -1))}
                        onMoveDown={i < draft.exercises.length - 1 && (() => move(i, 1))}
                        // Only asks when it would throw away ticked sets
                        onRemove={() =>
                          e.sets.some((s) => s.done) ? setRemoving({ index: i }) : removeExercise(i)
                        }
                        // Always asks: the member may only have meant to clear that set
                        onRemoveLastSet={() => setRemoving({ index: i, lastSet: true })}
                        handle={handle}
                      />
                    ) : (
                      <>
                        <ExerciseRow
                          exercise={e}
                          unit={unit}
                          onOpen={() => openExercise(e.added)}
                        />
                        {handle}
                      </>
                    )}
                    {tied(i) && (
                      <span className="tied" aria-hidden="true">
                        {t('supersetLink.superset')}
                      </span>
                    )}
                  </div>
                  {e.withNext && i < draft.exercises.length - 1 && (
                    <p className="superset-note">{t('workoutScreen.supersetWithTheOneBelow')}</p>
                  )}
                </Fragment>
              );
            })}
          </div>
        )}
        <button className="outline-btn wide" type="button" onClick={() => setPicking(true)}>
          {t('workoutScreen.addExercise')}
        </button>
        <div className="field">
          <label htmlFor="workout-notes">{t('workoutScreen.notes')}</label>
          {/* 2000 is the API's cap */}
          <textarea
            id="workout-notes"
            rows={3}
            maxLength={2000}
            value={draft.notes}
            onChange={(e) => setDraft({ ...draft, notes: e.target.value })}
          />
        </div>
        <ErrorMsg>{message || saving.message}</ErrorMsg>
        {draft.editingId ? (
          <div className="finish-row">
            <button
              className="login-btn"
              type="button"
              disabled={saving.loading}
              onClick={() => finish()}
            >
              {saving.loading ? t('workoutScreen.saving') : t('workoutScreen.saveChanges')}
            </button>
            <button className="outline-btn" type="button" onClick={onDone}>
              {t('workoutScreen.cancel')}
            </button>
          </div>
        ) : (
          <div className="finish-row stacked">
            <button
              className="login-btn"
              type="button"
              disabled={saving.loading}
              onClick={() => finish()}
            >
              {saving.loading ? t('workoutScreen.saving') : t('workoutScreen.finish')}
            </button>
            <button className="ghost-btn danger" type="button" onClick={() => setDiscarding(true)}>
              {t('workoutScreen.discardWorkout')}
            </button>
          </div>
        )}
      </main>
      {/* Outside <main>, which steps back behind a pop-up (index.css): that would move these pinned
          bars. Everyone sees it for a few seconds; a screen reader hears it */}
      <p role="status" className="visually-hidden">
        {moved}
      </p>
      <p className={note && now - note.at < 4000 ? 'pr-toast' : 'visually-hidden'} role="status">
        {note?.text}
      </p>
      {rest > 0 && (
        <RestBar
          left={rest}
          total={restEnds - restFrom}
          onMove={(ms) => setRest({ from: restFrom, ends: restEnds + ms })}
          onSkip={() => setRest(null)}
        />
      )}
      {picking && (
        <ExercisePicker
          token={token}
          howTo={plus && t('workoutScreen.addToWorkout')}
          onPick={addExercise}
          onClose={() => setPicking(false)}
        />
      )}
      {swapping?.standIns.length > 0 && (
        <SwapSheet
          exercise={swapping.exercise}
          standIns={swapping.standIns}
          onPick={swapTo}
          onOther={() => setSwapping({ ...swapping, standIns: [] })}
          onClose={() => setSwapping(null)}
        />
      )}
      {swapping?.standIns.length === 0 && (
        <ExercisePicker
          token={token}
          title={t('workoutScreen.swap', { name: swapping.exercise.name })}
          howTo={plus && t('workoutScreen.swapToThis')}
          startMuscle={library?.find((e) => e.id === swapping.exercise.id)?.primaryMuscles[0]}
          without={swapping.exercise.id}
          onPick={swapTo}
          onClose={() => setSwapping(null)}
        />
      )}
      {howTo &&
        (plus ? (
          <HowTo token={token} exercise={howTo} onClose={() => setHowTo(null)} />
        ) : (
          <UpgradeDialog token={token} onClose={() => setHowTo(null)} />
        ))}
      {plateWeight !== null && (
        <PlateSheet weight={plateWeight} unit={unit} onClose={() => setPlateWeight(null)} />
      )}
      {confirmingFinish && (
        <ConfirmDialog
          title={t('workoutScreen.finishWithUntickedSets')}
          body={t('workoutScreen.setsHaveNumbersButArent', { n: unticked })}
          confirmLabel={t('workoutScreen.finishAnyway')}
          onConfirm={() => {
            setConfirmingFinish(false);
            finish(true);
          }}
          onCancel={() => setConfirmingFinish(false)}
        />
      )}
      {removing !== null && (
        <ConfirmDialog
          title={t('workoutScreen.remove', { name: draft.exercises[removing.index].name })}
          body={
            removing.lastSet
              ? t('workoutScreen.thisIsItsOnlySet')
              : t('workoutScreen.itsTickedSetsAreRemoved')
          }
          confirmLabel={
            removing.lastSet ? t('workoutScreen.removeExercise') : t('workoutScreen.remove2')
          }
          danger
          onConfirm={() => {
            removeExercise(removing.index);
            setRemoving(null);
          }}
          onCancel={() => setRemoving(null)}
        />
      )}
      {discarding && (
        <ConfirmDialog
          title={t('workoutScreen.discardThisWorkout')}
          body={t('workoutScreen.everythingLoggedInItIs')}
          confirmLabel={t('workoutScreen.discard')}
          danger
          onConfirm={() => {
            cancelRestEnd();
            discardDraft(userId);
            onDone();
          }}
          onCancel={() => setDiscarding(false)}
        />
      )}
    </>
  );
}
