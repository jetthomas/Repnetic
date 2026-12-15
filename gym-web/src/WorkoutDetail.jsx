import { Fragment, useEffect, useRef, useState } from 'react';
import { createRoutine, deleteWorkout, getWorkout } from './api';
import ConfirmDialog from './ConfirmDialog';
import { loadDraft, plannedDraft } from './Draft';
import ErrorMsg from './ErrorMsg';
import Skeleton from './Skeleton';
import Notice from './Notice';
import { loadLibrary } from './exerciseCache';
import { exportCardImage } from './ExportImage';
import { ChevronLeft } from './icons';
import MoreMenu from './MoreMenu';
import { userIdOf } from './outbox';
import PlusLock from './PlusLock';
import ProgressChart from './ProgressChart';
import { typeName } from './setTypes';
import SupersetLink from './SupersetLink';
import { fromKg, weightUnit } from './units';
import useSubmit from './useSubmit';
import { dateText, workoutStats } from './week';
import useLoad from './useLoad';
import WorkoutShareCard from './WorkoutShareCard';

// One finished workout: its totals, then every set. Edit opens it on the workout screen;
// Do this again starts a new workout laid out the same way (`onRepeat` gets the new draft)
export default function WorkoutDetail({ token, plus, id, onBack, onEdit, onRepeat }) {
  const removal = useSubmit(); // a delete; its message if it failed
  const [charting, setCharting] = useState(null); // the exercise whose progress is showing
  const [deleting, setDeleting] = useState(false);
  const [notice, setNotice] = useState('');
  const repeating = useSubmit();
  const saving = useSubmit();
  const exporting = useSubmit();
  const cardRef = useRef(null); // the off-screen share card that gets turned into an image
  // The exercises' muscles, for the card's body. Loaded now, not on Export image: the share sheet
  // opens only within a few seconds of the tap. With no signal and no copy kept, no body
  const { data: library } = useLoad(() => loadLibrary(token), [token], 'library');
  const unit = weightUnit();
  // Back tapped while a repeat loads: it's dropped, or it would replace a workout started since
  const left = useRef(false);
  useEffect(() => {
    left.current = false; // StrictMode mounts twice
    return () => {
      left.current = true;
    };
  }, []);

  // The same exercises with the same sets (warm-ups and sides too); last time's numbers fill in
  function repeat() {
    const inProgress = () => {
      if (loadDraft(userIdOf(token))) {
        throw new Error('Finish or discard the workout in progress first.');
      }
    };
    repeating.run(async () => {
      inProgress();
      const next = await plannedDraft(
        token,
        workout.name,
        workout.exercises.map((e) => ({
          id: e.exerciseId,
          name: e.name,
          equipment: e.equipment,
          sets: e.sets.map((s) => ({ type: s.type, side: s.side })),
          withNext: e.supersetWithNext,
        })),
      );
      if (left.current) return;
      inProgress(); // one started in another tab while this loaded is kept
      onRepeat(next);
    });
  }

  // A routine of its exercises: as many sets as its working sets (a left-right pair counts once),
  // aiming for the reps, weight and RIR of the first one
  function saveAsRoutine() {
    setNotice('');
    saving.run(async () => {
      await createRoutine(token, {
        name: workout.name,
        exercises: workout.exercises.map((e) => {
          const working = e.sets.filter((s) => s.type !== 'warmup' && s.side !== 'R');
          return {
            exerciseId: e.exerciseId,
            sets: Math.min(20, Math.max(1, working.length)),
            reps: working[0]?.reps ?? null,
            weightKg: working[0]?.weightKg ?? null,
            rir: working[0]?.rir ?? null,
            supersetWithNext: e.supersetWithNext,
          };
        }),
      });
      setNotice('Saved as a routine. Start it from the Workout tab.');
    });
  }

  // The share card as a PNG: the phone's share sheet where there is one, otherwise a download
  function exportImage() {
    exporting.run(() => exportCardImage(cardRef.current, { name: workout.name }));
  }

  const { data: workout, error: loadError } = useLoad(
    () => getWorkout(token, id),
    [token, id],
    `workout-${id}`,
  );

  // Total weight moved: weight × reps over every working set (with the body weight on a bodyweight
  // set); warm-ups don't count
  const volume = workout?.exercises
    .flatMap((e) => e.sets)
    .filter((s) => s.type !== 'warmup')
    .reduce((sum, s) => sum + (s.weightKg + (s.bodyWeightKg ?? 0)) * s.reps, 0);

  function remove() {
    setDeleting(false);
    removal.run(async () => {
      await deleteWorkout(token, id);
      onBack();
    });
  }

  return (
    <main className="admin-content">
      <button className="ghost-btn back-btn" type="button" onClick={onBack}>
        <ChevronLeft size={18} /> Back
      </button>
      <ErrorMsg>{removal.message || loadError}</ErrorMsg>
      {!workout && !loadError && (
        // Its shape held while the workout loads: the date, name and figures on grey, then its cards
        <>
          <div className="page-head" aria-hidden="true">
            <div>
              <p className="eyebrow">
                <span className="skeleton-text">Tuesday 15 December</span>
              </p>
              <p className="page-title">
                <span className="skeleton-text">Push day</span>
              </p>
            </div>
          </div>
          <dl className="stat-grid stat-row" aria-hidden="true">
            {['Duration', 'Sets', 'Volume'].map((label) => (
              <div key={label} className="stat">
                <dt>{label}</dt>
                <dd>
                  <span className="skeleton-text">00 min</span>
                </dd>
              </div>
            ))}
          </dl>
          <Skeleton cards={2} lines={4} />
        </>
      )}
      {workout && (
        <>
          <div className="page-head">
            <div>
              <p className="eyebrow">
                {dateText(workout.date, { weekday: 'long', day: 'numeric', month: 'long' })}
              </p>
              <h1 className="page-title">{workout.name}</h1>
            </div>
            <div className="head-actions">
              <button
                className="pill-btn filled"
                type="button"
                disabled={repeating.loading}
                onClick={repeat}
              >
                {repeating.loading ? 'Starting…' : 'Do this again'}
              </button>
              <MoreMenu
                name={workout.name}
                actions={[
                  ['Save as routine', saveAsRoutine],
                  ['Export image', exportImage],
                  ['Edit', () => onEdit(workout)],
                  ['Delete', () => setDeleting(true), true],
                ]}
              />
            </div>
          </div>
          <ErrorMsg>{repeating.message || saving.message || exporting.message}</ErrorMsg>
          <Notice>{notice}</Notice>
          {(saving.loading || exporting.loading) && (
            <p className="msg" role="status">
              {saving.loading ? 'Saving the routine…' : 'Preparing the image…'}
            </p>
          )}
          <dl className="stat-grid stat-row">
            {workoutStats(workout, volume, unit).map(([label, value]) => (
              <div key={label} className="stat">
                <dt>{label}</dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>
          <div className="account-cards">
            {workout.notes && (
              <section className="card" aria-labelledby="notes-title">
                <h2 id="notes-title" className="eyebrow">
                  Notes
                </h2>
                <p className="notes-text">{workout.notes}</p>
              </section>
            )}
            {workout.exercises.map((e, i) => (
              <Fragment key={i}>
                <section className="card">
                  <div className="section-head">
                    <h2 className="card-title">{e.name}</h2>
                    <button
                      className="pill-btn"
                      type="button"
                      aria-expanded={charting === i}
                      onClick={() => setCharting(charting === i ? null : i)}
                    >
                      Progress
                    </button>
                  </div>
                  {charting === i && (
                    <div className="drop-in">
                      {plus ? (
                        <ProgressChart token={token} exerciseId={e.exerciseId} />
                      ) : (
                        <PlusLock token={token} feature="Progress charts" />
                      )}
                    </div>
                  )}
                  <ol className="set-list">
                    {e.sets.map((s, j) => (
                      // Its parts spaced apart with em spaces, not dotted: "Warm-up  L  80 kg × 8  RIR 2"
                      <li key={j}>
                        {s.type && (
                          <span className="row-sub">
                            {typeName(s.type)}
                            {'\u2003'}
                          </span>
                        )}
                        {s.side && `${s.side}\u2003`}
                        {fromKg(s.weightKg + (s.bodyWeightKg ?? 0), unit)} {unit} × {s.reps}
                        {/* A bodyweight set's load is the body weight plus what was added */}
                        {s.bodyWeightKg != null && (
                          <span className="row-sub">
                            {'\u2003'}body weight
                            {s.weightKg ? ` + ${fromKg(s.weightKg, unit)}` : ''}
                          </span>
                        )}
                        {s.rir != null && (
                          <span className="row-sub">
                            {'\u2003'}RIR {s.rir}
                          </span>
                        )}
                      </li>
                    ))}
                  </ol>
                  {e.notes && <p className="notes-text">{e.notes}</p>}
                </section>
                {e.supersetWithNext && i < workout.exercises.length - 1 && <SupersetLink on />}
              </Fragment>
            ))}
          </div>
          {/* Never seen: off to the side, only here so the export can turn it into an image */}
          <div style={{ position: 'fixed', left: -99999, top: 0 }} aria-hidden="true">
            <WorkoutShareCard
              ref={cardRef}
              workout={workout}
              unit={unit}
              volume={volume}
              library={library}
            />
          </div>
        </>
      )}
      {deleting && (
        <ConfirmDialog
          title="Delete this workout?"
          body="It's removed from your history, charts and streak for good."
          confirmLabel="Delete"
          danger
          onConfirm={remove}
          onCancel={() => setDeleting(false)}
        />
      )}
    </main>
  );
}
