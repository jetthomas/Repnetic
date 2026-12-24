import { Fragment, useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { getWeights, getWorkouts, logWeight, updateWorkout } from './api';
import ConfirmDialog from './ConfirmDialog';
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
import ExercisePicker from './ExercisePicker';
import { Play } from './icons';
import PlateSheet from './PlateSheet';
import Odometer from './Odometer';
import { flush, queue, userIdOf } from './outbox';
import { isPr } from './progression';
import RestBar from './RestBar';
import { cancelRestEnd, keepAwake, restBuzz, scheduleRestEnd, tickBuzz } from './restAlert';
import RoutineList from './RoutineList';
import { moveExercise, withoutExercise } from './supersets';
import { setKg, weightUnit } from './units';
import useBackView from './useBackView';
import useLoad from './useLoad';
import useSubmit from './useSubmit';
import { dayKey } from './week';
import { weightOn } from './weighIn';
import WorkoutRow from './WorkoutRow';
import {
  filled,
  isBodyweight,
  newSet,
  openAfter,
  suggestionFor,
  toWorkout,
  withSet,
} from './workout';
import WorkoutDetail from './WorkoutDetail';

// The workout in progress: the exercise being done is open, one row per set; the others a row each.
// With no draft it waits for Start, or starts one from a routine. `start` begins at once: true for
// an empty workout (the dashboard's Start), or a draft already laid out ("Do this again").
// `saved` opens a finished workout for editing instead; saving replaces it on the server
// The earliest a workout can be: the API refuses any before 1970 (check_workout in workouts.rs)
const OLDEST = Date.UTC(1970, 0, 1);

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

  useEffect(() => {
    // An edit lives only on this screen, so it never replaces a workout in progress
    if (draft && !draft.editingId) {
      saveDraft(userId, draft);
      draftChanged();
    }
  }, [userId, draft]);

  // Changed or ended on another device. Not under a past workout open here, or being edited: the one
  // in progress opens from Start then (begin)
  const { toast } = useDraftNews();
  useEffect(() => {
    if (saved || (!draft && (viewing || editId))) return;
    return onDraftReplaced(() => {
      const next = loadDraft(userId);
      setRemoving(null); // it goes by place in the list, which may have changed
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

  // The phone locked in a pocket: the iPhone app's notification says when the rest is over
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
          <h1 className="page-title">Workout</h1>
          <div className="head-actions">
            <button className="pill-btn filled red" type="button" onClick={() => begin(newDraft())}>
              <Play size={16} />
              Start workout
            </button>
            <button className="ghost-btn" type="button" onClick={() => begin(newPastDraft())}>
              Log a past workout
            </button>
          </div>
        </div>
        {/* Offline mode has no token: routines can't load, so leave them out */}
        {token && <RoutineList token={token} plus={plus} onStart={begin} />}
        {!recentError && recent?.length > 0 && (
          <section className="card" aria-labelledby="recent-title">
            <div className="section-head">
              <h2 id="recent-title" className="section-title">
                Recent workouts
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

  async function addExercise(exercise) {
    setPicking(false);
    // Shown at once, then last time's sets and the bests are filled in when they come: on weak
    // signal that takes up to 4 s, and an exercise that hadn't appeared yet got added twice.
    // `added` finds it again, wherever it is by then (the same exercise can be in twice)
    const added = crypto.randomUUID();
    setDraft((d) => ({
      ...d,
      exercises: [
        ...d.exercises,
        {
          added,
          id: exercise.id,
          name: exercise.name,
          equipment: exercise.equipment,
          previous: [],
          best: null, // no PRs until the bests are in (isPr)
          bestReps: null,
          sets: [newSet()],
        },
      ],
    }));
    openExercise(added);
    // No history (or no signal) just means an empty "previous" column and no PRs
    const { previous, best, bestReps, next } = await lastAndBest(token, exercise.id);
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
              // Laid out like last time (as many rows, warm-ups where they were, L/R rows if it was
              // unilateral), unless the member has already started on the one empty row
              ...(previous.length &&
                JSON.stringify(e.sets) === JSON.stringify([newSet()]) && {
                  unilateral: previous.some((p) => p.side),
                  sets: previous.map((p) => ({ ...newSet(), side: p.side, type: p.type })),
                }),
            },
      ),
    }));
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
      const plus = isBodyweight(exercise.equipment) ? '+' : '';
      const what =
        setKg(set, unit) === 0 ? `${set.reps} reps` : `${plus}${set.weight} ${unit} × ${set.reps}`;
      setPrNote({ text: `New PR · ${exercise.name} ${what}`, at });
    }
    // A workout typed in afterwards has no rests to time. In a superset, the rest comes after its
    // last exercise: straight on to the next one until then. The exercise's own rest, else the default
    if (!draft.past && !exercise.withNext)
      setRest({ from: at, ends: at + (ownRest(exercise.id) || restSeconds()) * 1000 });
    const next = openAfter(ticked, i, j);
    if (next !== i) openExercise(draft.exercises[next].added);
  }

  function move(i, by) {
    flushSync(() => {
      setDraft({ ...draft, exercises: moveExercise(draft.exercises, i, by) });
      setOpenId(draft.exercises[i].added);
    });
    // Cards are tall, so the one moved can land off the screen: follow it, back to its ⋯
    const card = document.getElementById(draft.exercises[i].added);
    card.querySelector('.exercise-head .ghost-btn').focus({ preventScroll: true });
    card.scrollIntoView({ block: 'nearest' });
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
      setMessage('Tick at least one set before finishing.');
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
    // The draft goes along, so if the server refuses this the member can reopen it and fix it
    queue(token, { clientId: draft.clientId, ...workout }, draft);
    cancelRestEnd();
    clearDraft(userId);
    flush(token);
    onDone();
  }

  const rest = restEnds - now;
  // The last thing worth saying: a new PR, or the rest running out. Shown for a few seconds
  const rested = restEnds > 0 && rest <= 0 && !(prNote?.at > restEnds) && !(toast?.at > restEnds);
  const latest = toast?.at > (prNote?.at ?? 0) ? toast : prNote;
  const note = rested ? { text: 'Rest over. Time for your next set.', at: restEnds } : latest;
  const sets = draft.exercises.flatMap((e) => e.sets);
  const done = sets.filter((s) => s.done).length;
  const openNow =
    draft.exercises.find((e) => e.added === openId) ??
    draft.exercises.find((e) => e.sets.some((s) => !s.done)) ??
    draft.exercises[0];

  return (
    <>
      <main className="admin-content workout">
        <div className="page-head workout-head">
          {/* The name is a box to type in, so the page's heading, the same name, is for screen readers */}
          <h1 className="visually-hidden">{draft.name || 'Workout in progress'}</h1>
          <div>
            <input
              className="page-title workout-name"
              aria-label="Workout name"
              maxLength={200}
              value={draft.name}
              onChange={(e) => setDraft({ ...draft, name: e.target.value })}
            />
          </div>
          {!draft.past && (
            <div className="page-title workout-clock" role="timer" aria-label="Workout time">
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
              {done} of {sets.length} {sets.length === 1 ? 'set' : 'sets'} done
            </span>
          </div>
        )}
        {/* Typed in afterwards, or a saved one being edited: when it was and how long, not a clock */}
        {draft.past && (
          <div className="field-pair">
            <div className="field past-when">
              <label htmlFor="past-date">When</label>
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
              <label htmlFor="past-minutes">Minutes</label>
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
          <div>
            {draft.exercises.map((e, i) => (
              // Keyed by its own id, as the same one can be in twice. Not by place: removing an exercise
              // would hand its card, and a set's pending Undo, to the one after it
              <Fragment key={e.added}>
                {e === openNow ? (
                  <ExerciseCard
                    exercise={e}
                    unit={unit}
                    showRir={showRir}
                    past={draft.past}
                    suggestion={optsFor(e).suggestion}
                    bodyKg={draft.bodyKg}
                    onBodyWeight={saveBodyWeight}
                    onChange={(change) => changeExercise(i, change)}
                    onTick={(j) => tick(i, j, Date.now())}
                    onPlates={setPlateWeight}
                    onSuperset={
                      i < draft.exercises.length - 1 &&
                      (() => changeExercise(i, (x) => ({ ...x, withNext: !x.withNext })))
                    }
                    onMoveUp={i > 0 && (() => move(i, -1))}
                    onMoveDown={i < draft.exercises.length - 1 && (() => move(i, 1))}
                    // Only asks when it would throw away ticked sets
                    onRemove={() =>
                      e.sets.some((s) => s.done) ? setRemoving({ index: i }) : removeExercise(i)
                    }
                    // Always asks: the member may only have meant to clear that set
                    onRemoveLastSet={() => setRemoving({ index: i, lastSet: true })}
                  />
                ) : (
                  <ExerciseRow exercise={e} unit={unit} onOpen={() => openExercise(e.added)} />
                )}
                {e.withNext && i < draft.exercises.length - 1 && (
                  <p className="superset-note">Superset with the one below</p>
                )}
              </Fragment>
            ))}
          </div>
        )}
        <button className="outline-btn wide" type="button" onClick={() => setPicking(true)}>
          Add exercise
        </button>
        <div className="field">
          <label htmlFor="workout-notes">Notes</label>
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
              {saving.loading ? 'Saving…' : 'Save changes'}
            </button>
            <button className="outline-btn" type="button" onClick={onDone}>
              Cancel
            </button>
          </div>
        ) : (
          <div className="finish-row stacked">
            <button className="login-btn" type="button" onClick={() => finish()}>
              Finish
            </button>
            <button className="ghost-btn danger" type="button" onClick={() => setDiscarding(true)}>
              Discard workout
            </button>
          </div>
        )}
      </main>
      {/* Outside <main>, which steps back behind a pop-up (index.css): that would move these pinned
          bars. Everyone sees it for a few seconds; a screen reader hears it */}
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
        <ExercisePicker token={token} onPick={addExercise} onClose={() => setPicking(false)} />
      )}
      {plateWeight !== null && (
        <PlateSheet weight={plateWeight} unit={unit} onClose={() => setPlateWeight(null)} />
      )}
      {confirmingFinish && (
        <ConfirmDialog
          title="Finish with unticked sets?"
          body={`${unticked} ${unticked === 1 ? 'set has numbers but isn’t' : 'sets have numbers but aren’t'} ticked, so ${unticked === 1 ? 'it won’t' : 'they won’t'} be saved.`}
          confirmLabel="Finish anyway"
          onConfirm={() => {
            setConfirmingFinish(false);
            finish(true);
          }}
          onCancel={() => setConfirmingFinish(false)}
        />
      )}
      {removing !== null && (
        <ConfirmDialog
          title={`Remove ${draft.exercises[removing.index].name}?`}
          body={
            removing.lastSet
              ? 'This is its only set, so removing it removes the whole exercise from this workout.'
              : 'Its ticked sets are removed too.'
          }
          confirmLabel={removing.lastSet ? 'Remove exercise' : 'Remove'}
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
          title="Discard this workout?"
          body="Everything logged in it is deleted, on your other devices too."
          confirmLabel="Discard"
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
