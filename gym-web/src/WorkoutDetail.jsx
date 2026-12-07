import { Fragment, useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { createRoutine, deleteWorkout, getWorkout } from './api';
import ConfirmDialog from './ConfirmDialog';
import { loadDraft, plannedDraft } from './Draft';
import ErrorMsg from './ErrorMsg';
import { loadLibrary } from './exerciseCache';
import { exportCardImage } from './ExportImage';
import { ChevronLeft } from './icons';
import { userIdOf } from './outbox';
import PlusLock from './PlusLock';
import ProgressChart from './ProgressChart';
import { typeName } from './setTypes';
import SupersetLink from './SupersetLink';
import { fromKg, weightUnit } from './units';
import useSubmit from './useSubmit';
import { dateText, duration } from './week';
import useLoad from './useLoad';
import WorkoutShareCard from './WorkoutShareCard';

// One finished workout: its totals, then every set. Edit opens it on the workout screen;
// Do this again starts a new workout laid out the same way (`onRepeat` gets the new draft)
export default function WorkoutDetail({ token, plus, id, onBack, onEdit, onRepeat }) {
  const [error, setError] = useState(''); // a delete that failed
  const [charting, setCharting] = useState(null); // the exercise whose progress is showing
  const [deleting, setDeleting] = useState(false);
  const [notice, setNotice] = useState('');
  const repeating = useSubmit();
  const saving = useSubmit();
  const exporting = useSubmit();
  const cardRef = useRef(null); // the off-screen share card that gets turned into an image
  const [library, setLibrary] = useState(null); // the exercises' muscles, for the card's body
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
  // The library is fetched only then; with no signal and no copy kept, the card goes without a body
  function exportImage() {
    exporting.run(async () => {
      const list = await loadLibrary(token).catch(() => null);
      flushSync(() => setLibrary(list));
      await exportCardImage(cardRef.current, { name: workout.name });
    });
  }

  const { data: workout, error: loadError } = useLoad(() => getWorkout(token, id), [token, id]);

  // Total weight moved: weight × reps over every working set (with the body weight on a bodyweight
  // set); warm-ups don't count
  const volume = workout?.exercises
    .flatMap((e) => e.sets)
    .filter((s) => s.type !== 'warmup')
    .reduce((sum, s) => sum + (s.weightKg + (s.bodyWeightKg ?? 0)) * s.reps, 0);

  async function remove() {
    setDeleting(false);
    try {
      await deleteWorkout(token, id);
      onBack();
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <main className="admin-content">
      <button className="ghost-btn back-btn" type="button" onClick={onBack}>
        <ChevronLeft size={18} /> Back
      </button>
      <ErrorMsg>{error || loadError}</ErrorMsg>
      {!workout && !loadError && <p className="msg">Loading workout…</p>}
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
              <button
                className="outline-btn"
                type="button"
                disabled={saving.loading}
                onClick={saveAsRoutine}
              >
                Save as routine
              </button>
              <button
                className="outline-btn"
                type="button"
                disabled={exporting.loading}
                onClick={exportImage}
              >
                {exporting.loading ? 'Preparing…' : 'Export image'}
              </button>
              <button className="outline-btn" type="button" onClick={() => onEdit(workout)}>
                Edit
              </button>
              <button className="ghost-btn danger" type="button" onClick={() => setDeleting(true)}>
                Delete
              </button>
            </div>
          </div>
          <ErrorMsg>{repeating.message || saving.message || exporting.message}</ErrorMsg>
          {notice && (
            <p className="msg success" role="status">
              {notice}
            </p>
          )}
          <dl className="stat-grid">
            {[
              ['Duration', workout.durationSec ? duration(workout.durationSec) : '–'],
              ['Sets', workout.sets],
              ['Volume', `${Math.round(fromKg(volume, unit)).toLocaleString()} ${unit}`],
            ].map(([label, value]) => (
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
                  {charting === i &&
                    (plus ? (
                      <ProgressChart token={token} exerciseId={e.exerciseId} />
                    ) : (
                      <PlusLock token={token} feature="Progress charts" />
                    ))}
                  <ol className="set-list">
                    {e.sets.map((s, j) => (
                      <li key={j}>
                        {s.type && <span className="row-sub">{typeName(s.type)} · </span>}
                        {s.side && `${s.side} · `}
                        {fromKg(s.weightKg + (s.bodyWeightKg ?? 0), unit)} {unit} × {s.reps}
                        {/* A bodyweight set's load is the body weight plus what was added */}
                        {s.bodyWeightKg != null && (
                          <span className="row-sub">
                            {' '}
                            · body weight{s.weightKg ? ` + ${fromKg(s.weightKg, unit)}` : ''}
                          </span>
                        )}
                        {s.rir != null && <span className="row-sub"> · RIR {s.rir}</span>}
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
