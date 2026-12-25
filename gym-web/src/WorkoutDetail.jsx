import { useRef, useState } from 'react';
import { createRoutine, deleteWorkout, getWorkout } from './api';
import ConfirmDialog from './ConfirmDialog';
import { loadDraft, plannedDraft } from './Draft';
import ErrorMsg from './ErrorMsg';
import Skeleton from './Skeleton';
import Notice from './Notice';
import { loadLibrary } from './exerciseCache';
import { exportCardImage } from './ExportImage';
import MoreMenu from './MoreMenu';
import { userIdOf } from './outbox';
import PlusLock from './PlusLock';
import ProgressChart from './ProgressChart';
import StatRow from './StatRow';
import { weightUnit } from './units';
import useLeft from './useLeft';
import useSubmit from './useSubmit';
import { dateText, volumeOf, workoutStats } from './week';
import useLoad from './useLoad';
import WorkoutCards from './WorkoutCards';
import WorkoutShareCard from './WorkoutShareCard';
import { t } from './text';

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
  const left = useLeft();

  // The same exercises with the same sets (warm-ups and sides too); last time's numbers fill in
  function repeat() {
    const inProgress = () => {
      if (loadDraft(userIdOf(token))) {
        throw new Error(t('workoutDetail.finishOrDiscardTheWorkout'));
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
      setNotice(t('workoutDetail.savedAsARoutineStart'));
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

  const volume = workout && volumeOf(workout);

  function remove() {
    setDeleting(false);
    removal.run(async () => {
      await deleteWorkout(token, id);
      onBack();
    });
  }

  return (
    <main className="admin-content narrow">
      <button className="ghost-btn back-btn" type="button" onClick={onBack}>
        {t('workoutDetail.back')}
      </button>
      <ErrorMsg>{removal.message || loadError}</ErrorMsg>
      {!workout && !loadError && (
        // Its shape held while the workout loads: the date, name and figures on grey, then its cards
        <>
          <div className="page-head" aria-hidden="true">
            <div>
              <p className="eyebrow">
                <span className="skeleton-text">{t('workoutDetail.tuesday15December')}</span>
              </p>
              <p className="page-title">
                <span className="skeleton-text">{t('workoutDetail.pushDay')}</span>
              </p>
            </div>
          </div>
          <StatRow
            aria-hidden="true"
            stats={[
              t('workoutDetail.duration'),
              t('workoutDetail.sets'),
              t('workoutDetail.volume'),
            ].map((label) => [
              label,
              <span key={label} className="skeleton-text">
                {t('workoutDetail.n00Min')}
              </span>,
            ])}
          />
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
                {repeating.loading ? t('workoutDetail.starting') : t('workoutDetail.doThisAgain')}
              </button>
              <MoreMenu
                name={workout.name}
                actions={[
                  [t('workoutDetail.saveAsRoutine'), saveAsRoutine],
                  [t('workoutDetail.exportImage'), exportImage],
                  [t('workoutDetail.edit'), () => onEdit(workout)],
                  [t('workoutDetail.delete'), () => setDeleting(true), true],
                ]}
              />
            </div>
          </div>
          <ErrorMsg>{repeating.message || saving.message || exporting.message}</ErrorMsg>
          <Notice>{notice}</Notice>
          {(saving.loading || exporting.loading) && (
            <p className="msg" role="status">
              {saving.loading
                ? t('workoutDetail.savingTheRoutine')
                : t('workoutDetail.preparingTheImage')}
            </p>
          )}
          <StatRow stats={workoutStats(workout, volume, unit)} />
          <WorkoutCards
            workout={workout}
            head={(e, i) => (
              <>
                <div className="section-head split-head">
                  <h2 className="card-title">{e.name}</h2>
                  <button
                    className="pill-btn"
                    type="button"
                    aria-expanded={charting === i}
                    onClick={() => setCharting(charting === i ? null : i)}
                  >
                    {t('workoutDetail.progress')}
                  </button>
                </div>
                {charting === i && (
                  <div className="drop-in">
                    {plus ? (
                      <ProgressChart token={token} exerciseId={e.exerciseId} />
                    ) : (
                      <PlusLock token={token} feature={t('workoutDetail.progressCharts')} />
                    )}
                  </div>
                )}
              </>
            )}
          />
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
          title={t('workoutDetail.deleteThisWorkout')}
          body={t('workoutDetail.itsRemovedFromYourHistory')}
          confirmLabel={t('workoutDetail.delete')}
          danger
          onConfirm={remove}
          onCancel={() => setDeleting(false)}
        />
      )}
    </main>
  );
}
