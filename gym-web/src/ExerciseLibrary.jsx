import { useState } from 'react';
import {
  createExercise,
  createMyExercise,
  deleteExercise,
  deleteMyExercise,
  getExerciseRoutines,
  getExercises,
  updateExercise,
  updateMyExercise,
} from './api';
import ConfirmDialog from './ConfirmDialog';
import ErrorMsg from './ErrorMsg';
import ExerciseForm from './ExerciseForm';
import { ExerciseRows, ExerciseSearch } from './ExerciseSearch';
import PlusLock from './PlusLock';
import Skeleton from './Skeleton';
import useLoad from './useLoad';
import useSubmit from './useSubmit';

// Free members add this many of their own; the API checks it too
const FREE_OWN_EXERCISES = 5;

// ", and from the 12 routines it's in"
const inRoutines = (n) => {
  if (n === null) return ", and from any routine it's in";
  if (n === 0) return ". It isn't in any routine";
  return n === 1 ? ", and from the 1 routine it's in" : `, and from the ${n} routines it's in`;
};

// Search, add, edit and delete exercises. On the Admin screen it's the shared library every member
// uses; with `mine` (Settings) it's the member's own, which only they see
export default function ExerciseLibrary({ token, mine = false, plus = false }) {
  const [q, setQ] = useState('');
  const [muscle, setMuscle] = useState('');
  const removal = useSubmit(); // a delete; its message if it failed
  const [editing, setEditing] = useState(null); // null = list; {} = new exercise; an exercise = edit it
  const [deleting, setDeleting] = useState(null); // the exercise awaiting a yes
  // The shared library is long, so it starts hidden; searching or picking a muscle opens it
  const [open, setOpen] = useState(mine);
  const id = mine ? 'my-exercises' : 'exercises';
  const [routines, setRoutines] = useState(null); // how many hold the one awaiting a yes; null = not known
  // The dialog opens at once and the count joins it when it comes. If it can't, it says so without one
  function askDelete(e) {
    setDeleting(e);
    setRoutines(null);
    if (!mine)
      getExerciseRoutines(token, e.id).then(
        (r) => setRoutines(r.routines),
        () => {},
      );
  }

  // The whole library once, searched here like the workout's picker; loaded again after each change
  // The API sends the shared ones and the member's own together; each screen keeps its half.
  // exercises: undefined = still loading
  const {
    data: exercises,
    error: loadError,
    reload,
  } = useLoad(
    () => getExercises(token).then((list) => list.filter((e) => e.mine === mine)),
    [token, mine],
    `exercises-${mine}`,
  );
  // Ones already made stay editable; only adding another needs Plus
  const full = mine && plus === false && exercises?.length >= FREE_OWN_EXERCISES;

  function done() {
    setEditing(null);
    reload();
  }

  function handleDelete() {
    const e = deleting;
    setDeleting(null);
    // Back to the list first: its Delete button can't be pressed twice, and the list is where errors show
    setEditing(null);
    removal.run(async () => {
      await (mine ? deleteMyExercise : deleteExercise)(token, e.id);
      done();
    });
  }

  function save(body) {
    if (editing.id) return (mine ? updateMyExercise : updateExercise)(token, editing.id, body);
    return (mine ? createMyExercise : createExercise)(token, body);
  }

  return (
    <section
      className="card hero"
      aria-labelledby={mine ? undefined : `${id}-title`}
      aria-label={mine ? 'Your exercises' : undefined}
    >
      {/* Mine: its own page's heading names it, so here just what it's for and the Add button */}
      <div className={mine ? 'section-head split-head' : 'section-head'}>
        <div>
          {!mine && (
            <h2 id={`${id}-title`} className="card-title">
              Exercises
            </h2>
          )}
          <p className="row-sub">
            {mine
              ? 'Add one the library is missing, with the muscles it works. Only you see it.'
              : 'Search and manage your library.'}
          </p>
        </div>
        {!editing && (
          <>
            {/* A member's own list is short enough to show without searching */}
            {!mine && (
              <>
                <ExerciseSearch
                  q={q}
                  muscle={muscle}
                  onSearch={(v) => {
                    setQ(v);
                    setOpen(true);
                  }}
                  onMuscle={(v) => {
                    setMuscle(v);
                    setOpen(true);
                  }}
                />
                <button
                  className="outline-btn"
                  type="button"
                  aria-expanded={open}
                  aria-controls={`${id}-results`}
                  onClick={() => setOpen(!open)}
                >
                  {open ? 'Hide list' : 'Show list'}
                </button>
              </>
            )}
            {!full && (
              <button
                className={mine ? 'outline-btn' : 'pill-btn filled'}
                type="button"
                onClick={() => setEditing({})}
              >
                Add exercise
              </button>
            )}
          </>
        )}
      </div>

      {editing ? (
        <ExerciseForm
          // A new key resets the form's fields when switching between exercises
          key={editing.id ?? 'new'}
          exercise={editing.id ? editing : null}
          onSave={save}
          onSaved={done}
          onDelete={() => askDelete(editing)}
          onCancel={() => setEditing(null)}
        />
      ) : (
        <>
          <ErrorMsg>{removal.message || loadError}</ErrorMsg>
          <div id={`${id}-results`} className={mine ? undefined : 'drop-in'} hidden={!open}>
            {exercises === undefined && !loadError && <Skeleton lines={1} />}
            {mine && exercises?.length === 0 && (
              <p className="row-sub">You haven't added any yet.</p>
            )}
            {exercises?.length > 0 && (
              <ExerciseRows
                library={exercises}
                q={q}
                muscle={muscle}
                shown={100}
                onPick={setEditing}
              />
            )}
            {full && (
              <PlusLock
                token={token}
                feature={`Adding more than ${FREE_OWN_EXERCISES} exercises of your own`}
              />
            )}
          </div>
        </>
      )}

      {deleting && (
        <ConfirmDialog
          title={`Delete ${deleting.name}?`}
          body={
            mine
              ? "It's removed from your list and from any routine it's in. One that's in a logged workout can't be deleted."
              : `It's removed for every member${inRoutines(routines)}. Exercises already in a logged workout can't be deleted.`
          }
          confirmLabel="Delete"
          danger
          busy={removal.loading}
          onConfirm={handleDelete}
          onCancel={() => setDeleting(null)}
        />
      )}
    </section>
  );
}
