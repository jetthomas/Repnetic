import { useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { getRecentExercises } from './api';
import ErrorMsg from './ErrorMsg';
import { SkeletonRows } from './Skeleton';
import { HowToSteps } from './HowTo';
import { ExerciseRows, ExerciseSearch } from './ExerciseSearch';
import useModal, { closeOnBackdrop, focusOnOpen } from './useModal';
import useLoad from './useLoad';
import { loadLibrary } from './exerciseCache';
import { t } from './text';

// The sheet for adding an exercise to the workout in progress (or picking one for anything else).
// sharedOnly: without the member's own, for a routine someone else will use. howTo: the words on the
// button that adds an exercise from its steps; without them (no Plus) the list has no How to.
// startMuscle: the muscle to show first; without: the id of one to leave out (the one being swapped)
export default function ExercisePicker({
  token,
  title = t('exercisePicker.addExercise'),
  sharedOnly = false,
  howTo,
  startMuscle = '',
  without,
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
  const [muscle, setMuscle] = useState(startMuscle);
  // The whole library once; searching then happens here, with no request per key.
  // library: undefined = still loading
  const { data: all, error } = useLoad(() => loadLibrary(token), [token], 'library');
  const library = all?.filter((e) => !(sharedOnly && e.mine) && e.id !== without);
  // For a swap, the ones mainly for the muscle come first: an ab roller works the shoulders too
  const mainly = (e) => e.primaryMuscles.includes(muscle);
  if (startMuscle) library?.sort((a, b) => mainly(b) - mainly(a));
  // Most people repeat the same few, so with nothing typed those come first. Extra: if it fails,
  // the list is just A to Z
  const { data: recentIds } = useLoad(() => getRecentExercises(token), [token], 'recent-exercises');
  const recent =
    library && !q && !muscle
      ? (recentIds ?? []).map((id) => library.find((e) => e.id === id)).filter(Boolean)
      : [];

  // The exercise whose steps show in place of the list, which stays as it was underneath: `from` is
  // how far down it was and the How to tapped, to go back to
  const [looking, setLooking] = useState(null);
  const from = useRef(null);
  function look(exercise, button) {
    from.current = { button, top: ref.current.scrollTop };
    flushSync(() => setLooking(exercise));
    ref.current.scrollTop = 0;
    ref.current.querySelector('.back-to-list').focus();
  }
  function backToList() {
    flushSync(() => setLooking(null));
    ref.current.scrollTop = from.current.top;
    from.current.button.focus({ preventScroll: true });
  }
  // Escape, Back, a swipe down or a tap outside: from the steps to the list, then from the list out
  function leave(e) {
    if (!looking) return onClose();
    e?.preventDefault();
    backToList();
  }
  const rows = { onPick, onHowTo: howTo && look };

  return (
    <dialog
      ref={ref}
      className="sheet picker"
      aria-labelledby="picker-title"
      // Tapping outside closes it
      closedby="any"
      onCancel={leave}
      // Chrome doesn't always let onCancel keep it open. So Escape is caught before that, and if the
      // browser closes it anyway (Back on Android), it's closed here too, or it couldn't open again.
      // `open`: StrictMode closes and reopens it as it mounts
      onKeyDown={(e) => looking && e.key === t('exercisePicker.escape') && leave(e)}
      onClose={(e) => !e.currentTarget.open && onClose()}
      onClick={(e) => closeOnBackdrop(leave)(e)}
    >
      {looking && (
        <>
          <button className="ghost-btn back-to-list" type="button" onClick={backToList}>
            {t('exercisePicker.backToTheList')}
          </button>
          <h2 id="picker-title">
            <span className="visually-hidden">{t('exercisePicker.howToDo')} </span>
            {looking.name}
          </h2>
          <HowToSteps token={token} exercise={looking} />
          <div className="how-to-add">
            <button className="pill-btn filled" type="button" onClick={() => onPick(looking)}>
              {howTo}
            </button>
          </div>
        </>
      )}
      <div hidden={!!looking}>
        <div className="section-head split-head">
          <h2 id={looking ? undefined : 'picker-title'}>{title}</h2>
          <button className="pill-btn" type="button" onClick={onClose}>
            {t('exercisePicker.close')}
          </button>
        </div>
        <search className="section-head">
          <ExerciseSearch q={q} muscle={muscle} onSearch={setQ} onMuscle={setMuscle} />
        </search>
        <ErrorMsg>{error}</ErrorMsg>
        {library === undefined && !error && (
          <>
            <span className="visually-hidden" role="status">
              {t('exercisePicker.loading')}
            </span>
            <div className="group exercise-list">
              <SkeletonRows rows={6} />
            </div>
          </>
        )}
        {recent.length > 0 && (
          <>
            <h3 className="group-title">{t('exercisePicker.recent')}</h3>
            <ExerciseRows library={recent} q="" muscle="" shown={10} {...rows} />
            <h3 className="group-title">{t('exercisePicker.allExercises')}</h3>
          </>
        )}
        {library && <ExerciseRows library={library} q={q} muscle={muscle} shown={50} {...rows} />}
      </div>
    </dialog>
  );
}
