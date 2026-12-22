import { useEffect, useState } from 'react';
import { getRecentExercises } from './api';
import ErrorMsg from './ErrorMsg';
import { SkeletonRows } from './Skeleton';
import { ExerciseRows, ExerciseSearch } from './ExerciseSearch';
import useModal, { closeOnBackdrop, focusOnOpen } from './useModal';
import useLoad from './useLoad';
import { loadLibrary } from './exerciseCache';

// The sheet for adding an exercise to the workout in progress (or picking one for anything else).
// sharedOnly: without the member's own, for a routine someone else will use
export default function ExercisePicker({
  token,
  title = 'Add exercise',
  sharedOnly = false,
  onPick,
  onClose,
}) {
  const ref = useModal();
  // Opening the dialog (useModal, just above, so it runs first) focuses its first button, Close;
  // the search box is what the member came for
  useEffect(
    () => focusOnOpen(ref.current, ref.current.querySelector('input[type="search"]')),
    [ref],
  );
  const [q, setQ] = useState('');
  const [muscle, setMuscle] = useState('');
  // The whole library once; searching then happens here, with no request per key.
  // library: undefined = still loading
  const { data: all, error } = useLoad(() => loadLibrary(token), [token], 'library');
  const library = sharedOnly ? all?.filter((e) => !e.mine) : all;
  // Most people repeat the same few, so with nothing typed those come first. Extra: if it fails,
  // the list is just A to Z
  const { data: recentIds } = useLoad(() => getRecentExercises(token), [token], 'recent-exercises');
  const recent =
    library && !q && !muscle
      ? (recentIds ?? []).map((id) => library.find((e) => e.id === id)).filter(Boolean)
      : [];

  return (
    <dialog
      ref={ref}
      className="sheet picker"
      aria-labelledby="picker-title"
      // Tapping outside closes it
      closedby="any"
      onCancel={onClose}
      onClick={closeOnBackdrop(onClose)}
    >
      <div className="section-head split-head">
        <h2 id="picker-title">{title}</h2>
        <button className="pill-btn" type="button" onClick={onClose}>
          Close
        </button>
      </div>
      <search className="section-head">
        <ExerciseSearch q={q} muscle={muscle} onSearch={setQ} onMuscle={setMuscle} />
      </search>
      <ErrorMsg>{error}</ErrorMsg>
      {library === undefined && !error && (
        <>
          <span className="visually-hidden" role="status">
            Loading…
          </span>
          <div className="group exercise-list">
            <SkeletonRows rows={6} />
          </div>
        </>
      )}
      {recent.length > 0 && (
        <>
          <h3 className="group-title">Recent</h3>
          <ExerciseRows library={recent} q="" muscle="" shown={10} onPick={onPick} />
          <h3 className="group-title">All exercises</h3>
        </>
      )}
      {library && (
        <ExerciseRows library={library} q={q} muscle={muscle} shown={50} onPick={onPick} />
      )}
    </dialog>
  );
}
