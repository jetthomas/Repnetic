import { useState } from 'react';
import { deleteRoutine, getRoutines } from './api';
import ConfirmDialog from './ConfirmDialog';
import { plannedDraft, routinePlan } from './Draft';
import ErrorMsg from './ErrorMsg';
import usePageShape from './pageShape';
import PlusLock from './PlusLock';
import ReadySplits from './ReadySplits';
import RoutineEditor from './RoutineEditor';
import RoutineText from './RoutineText';
import { SkeletonRows } from './Skeleton';
import useBackView from './useBackView';
import useLeft from './useLeft';
import useLoad from './useLoad';
import useSubmit from './useSubmit';
import { t } from './text';

// Free members keep this many routines; the API checks it too
export const FREE_ROUTINES = 3;

// The Workout tab's routines, shown while no workout is running: start one in a tap, or make,
// change and delete them. Starting lays out a new workout and hands it to `onStart`
export default function RoutineList({ token, plus, onStart }) {
  const removal = useSubmit(); // a delete; its message if it failed
  // null = the list; 'new', or the id of the routine to edit. In history, so Back returns to the list
  const [editId, setEditId, closeEditing] = useBackView('routine', null);
  const [deleting, setDeleting] = useState(null); // the routine awaiting a yes
  const [starting, setStarting] = useState(null); // the id of the routine being laid out
  const [planning, setPlanning] = useState(false); // the ready-made plans sheet is open

  // routines: undefined = still loading
  const {
    data: routines,
    error: loadError,
    setData: setRoutines,
    reload,
  } = useLoad(() => getRoutines(token), [token], 'routines');
  // How many there are, or were last time while they load; three for a phone that doesn't know
  const { routines: count = 3 } = usePageShape(token, { routines: routines?.length });

  // undefined for another member's routine left in history: the list shows instead
  const editing = editId === 'new' ? {} : routines?.find((r) => r.id === editId);

  const left = useLeft();

  async function start(routine) {
    setStarting(routine.id);
    const draft = await plannedDraft(token, routine.name, routinePlan(routine));
    if (!left.current) onStart(draft);
  }

  function done() {
    closeEditing();
    reload();
  }

  // Gone at once, its editor with it; back in its place if the delete fails
  function remove() {
    const r = deleting;
    setDeleting(null);
    const at = routines.findIndex((x) => x.id === r.id);
    removal.run(async () => {
      setRoutines((list) => list.filter((x) => x.id !== r.id));
      if (editing?.id === r.id) closeEditing();
      try {
        await deleteRoutine(token, r.id);
      } catch (err) {
        // Unless a reload since has put it back already
        setRoutines((list) => (list.some((x) => x.id === r.id) ? list : list.toSpliced(at, 0, r)));
        throw err;
      }
      reload();
    });
  }

  if (editing) {
    return (
      <>
        <RoutineEditor
          token={token}
          plus={plus}
          routine={editing.id ? editing : null}
          onSaved={done}
          onDelete={() => setDeleting(editing)}
          onCancel={closeEditing}
        />
        {deleting && (
          <ConfirmDialog
            title={t('routineList.delete', { name: deleting.name })}
            body={t('routineList.theRoutineGoesWorkoutsYou')}
            confirmLabel={t('routineList.delete2')}
            danger
            busy={removal.loading}
            onConfirm={remove}
            onCancel={() => setDeleting(null)}
          />
        )}
      </>
    );
  }

  // A PT's come on top of a free member's own, as in the API
  const own = routines?.filter((r) => !r.fromPt).length;
  const full = plus === false && own >= FREE_ROUTINES;
  return (
    <section className="card hero" aria-labelledby="routines-title">
      <div className="section-head split-head">
        <div>
          <h2 id="routines-title" className="section-title">
            {t('routineList.routines')}
          </h2>
          <p className="row-sub">{t('routineList.yourOwnWorkoutPlansStarted')}</p>
        </div>
        {(routines || !loadError) && !full && (
          <button
            className="outline-btn"
            type="button"
            disabled={!routines}
            onClick={() => setEditId('new')}
          >
            {t('routineList.newRoutine')}
          </button>
        )}
      </div>
      <ErrorMsg>{removal.message || loadError}</ErrorMsg>
      {routines === undefined && !loadError && (
        <>
          <span className="visually-hidden" role="status">
            {t('routineList.loading')}
          </span>
          <SkeletonRows
            rows={count}
            long
            end={
              <>
                <span className="ghost-btn">{t('routineList.edit')}</span>
                <span className="pill-btn tint">{t('routineList.start')}</span>
              </>
            }
          />
        </>
      )}
      {count === 0 && !loadError && (
        <p className="hint none-yet">{t('routineList.noneYetMakeOneHere')}</p>
      )}
      {routines?.map((r) => (
        <div className="row static" key={r.id}>
          <RoutineText routine={r} from={t('routineList.fromYourPt')} />
          <button
            className="ghost-btn"
            type="button"
            aria-label={t('routineList.edit2', { name: r.name })}
            onClick={() => setEditId(r.id)}
          >
            {t('routineList.edit')}
          </button>
          <button
            className="pill-btn tint"
            type="button"
            disabled={starting !== null || r.exercises.length === 0}
            onClick={() => start(r)}
          >
            {starting === r.id ? t('routineList.starting') : t('routineList.start')}
          </button>
        </div>
      ))}
      {full && (
        <PlusLock
          token={token}
          feature={t('routineList.keepingMoreThanRoutines', { max: FREE_ROUTINES })}
        />
      )}
      {(routines || !loadError) && (
        <button
          className="add-btn"
          type="button"
          disabled={!routines}
          onClick={() => setPlanning(true)}
        >
          {t('routineList.readyMadePlans')}
        </button>
      )}
      {planning && (
        <ReadySplits
          token={token}
          free={plus ? Infinity : FREE_ROUTINES - own}
          onAdded={reload}
          onClose={() => setPlanning(false)}
        />
      )}
    </section>
  );
}
