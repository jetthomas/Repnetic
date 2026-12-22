import { askLater, pickDraft, settleLate, useDraftNews } from './draftSync';
import useModal from './useModal';

// The two questions only the member can answer about a workout in progress on two devices
// (draftSync.js). `onCarryOn` opens the workout they picked
export default function DraftAsk({ onCarryOn }) {
  const { ask } = useDraftNews();
  if (!ask) return null;
  return ask.kind === 'two' ? <Two ask={ask} onCarryOn={onCarryOn} /> : <Late ask={ask} />;
}

function Two({ ask, onCarryOn }) {
  const ref = useModal();
  const row = (draft, theirs) => {
    const sets = draft.exercises.flatMap((e) => e.sets);
    const name = draft.name || 'Workout';
    return (
      <div className="row static">
        <span className="row-text">
          {name}
          <span className="row-sub">
            {sets.filter((s) => s.done).length} of {sets.length} sets done, on{' '}
            {theirs ? 'another' : 'this'} device
          </span>
        </span>
        <button
          className={`pill-btn${theirs ? '' : ' filled'}`}
          type="button"
          aria-label={`Carry on with ${name}, on ${theirs ? 'another' : 'this'} device`}
          onClick={() => {
            pickDraft(theirs);
            onCarryOn?.();
          }}
        >
          Carry on
        </button>
      </div>
    );
  };
  return (
    <dialog ref={ref} className="sheet" aria-labelledby="sheet-title" onCancel={askLater}>
      <h2 id="sheet-title">Two workouts in progress</h2>
      <p>Pick the one to carry on with. The other is saved to History with the sets you ticked.</p>
      <div className="list draft-pick">
        {row(ask.mine, false)}
        {row(ask.theirs, true)}
      </div>
    </dialog>
  );
}

function Late({ ask }) {
  const ref = useModal();
  const how = ask.finished ? 'finished' : 'discarded';
  const one = ask.sets === 1;
  return (
    <dialog ref={ref} className="sheet" aria-labelledby="sheet-title" onCancel={askLater}>
      <h2 id="sheet-title">
        {ask.name || 'Your workout'} was already {how}
      </h2>
      <p>
        You {how} it on another device. {ask.sets} {one ? 'set' : 'sets'} ticked here{' '}
        {one ? 'isn’t' : 'aren’t'} in it. Keep {one ? 'it' : 'them'} as a separate workout?
      </p>
      <div className="sheet-actions">
        <button className="pill-btn" type="button" onClick={() => settleLate(false)}>
          Leave {one ? 'it' : 'them'} out
        </button>
        <button className="pill-btn filled" type="button" onClick={() => settleLate(true)}>
          Keep {one ? 'it' : 'them'}
        </button>
      </div>
    </dialog>
  );
}
