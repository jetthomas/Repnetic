import { useState } from 'react';
import { deleteRoutine, getRoutines } from './api';
import ConfirmDialog from './ConfirmDialog';
import { plannedDraft, routinePlan } from './Draft';
import ErrorMsg from './ErrorMsg';
import PlusLock from './PlusLock';
import ReadySplits from './ReadySplits';
import RoutineEditor from './RoutineEditor';
import RoutineText from './RoutineText';
import { SkeletonRows } from './Skeleton';
import useBackView from './useBackView';
import useLeft from './useLeft';
import useLoad from './useLoad';
import useSubmit from './useSubmit';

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
          routine={editing.id ? editing : null}
          onSaved={done}
          onDelete={() => setDeleting(editing)}
          onCancel={closeEditing}
        />
        {deleting && (
          <ConfirmDialog
            title={`Delete ${deleting.name}?`}
            body="The routine goes; workouts you did from it stay in your history."
            confirmLabel="Delete"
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
            Routines
          </h2>
          <p className="row-sub">Your own workout plans, started in one tap.</p>
        </div>
        {(routines || !loadError) && !full && (
          <button
            className="outline-btn"
            type="button"
            disabled={!routines}
            onClick={() => setEditId('new')}
          >
            New routine
          </button>
        )}
      </div>
      <ErrorMsg>{removal.message || loadError}</ErrorMsg>
      {routines === undefined && !loadError && (
        <>
          <span className="visually-hidden" role="status">
            Loading…
          </span>
          <SkeletonRows end={<span className="pill-btn tint">Start</span>} />
        </>
      )}
      {routines?.length === 0 && (
        <p className="row-sub">
          None yet. Make one here, or open a past workout and save it as one.
        </p>
      )}
      {routines?.map((r) => (
        <div className="row static" key={r.id}>
          <RoutineText routine={r} from="From your PT" />
          <button
            className="ghost-btn"
            type="button"
            aria-label={`Edit ${r.name}`}
            onClick={() => setEditId(r.id)}
          >
            Edit
          </button>
          <button
            className="pill-btn tint"
            type="button"
            disabled={starting !== null || r.exercises.length === 0}
            onClick={() => start(r)}
          >
            {starting === r.id ? 'Starting…' : 'Start'}
          </button>
        </div>
      ))}
      {full && <PlusLock token={token} feature={`Keeping more than ${FREE_ROUTINES} routines`} />}
      {(routines || !loadError) && (
        <button
          className="add-btn"
          type="button"
          disabled={!routines}
          onClick={() => setPlanning(true)}
        >
          + Ready-made plans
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
