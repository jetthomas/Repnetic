import { useEffect, useState } from 'react';
import ErrorMsg from './ErrorMsg';
import { ExerciseRows, ExerciseSearch } from './ExerciseSearch';
import useModal, { closeOnBackdrop } from './useModal';
import useLoad from './useLoad';
import { loadLibrary } from './exerciseCache';

// The sheet for adding an exercise to the workout in progress (or picking one for anything else)
export default function ExercisePicker({ token, title = 'Add exercise', onPick, onClose }) {
  const ref = useModal();
  // Opening the dialog (useModal, just above, so it runs first) focuses its first button, Close;
  // the search box is what the member came for
  useEffect(() => ref.current.querySelector('input[type="search"]').focus(), [ref]);
  const [q, setQ] = useState('');
  const [muscle, setMuscle] = useState('');
  // The whole library once; searching then happens here, with no request per key.
  // library: undefined = still loading
  const { data: library, error } = useLoad(() => loadLibrary(token), [token], 'library');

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
      {library === undefined && !error && <p className="msg">Loading exercises…</p>}
      {library && (
        <ExerciseRows library={library} q={q} muscle={muscle} shown={50} onPick={onPick} />
      )}
    </dialog>
  );
}
