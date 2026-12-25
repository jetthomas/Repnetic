import { askLater, pickDraft, settleLate, useDraftNews } from './draftSync';
import useModal from './useModal';
import { t } from './text';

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
    const name = draft.name || t('draftAsk.workout');
    return (
      <div className="row static">
        <span className="row-text">
          {name}
          <span className="row-sub">
            {theirs
              ? t('draftAsk.ofSetsDoneOnAnother', {
                  done: sets.filter((s) => s.done).length,
                  n: sets.length,
                })
              : t('draftAsk.ofSetsDoneOnThis', {
                  done: sets.filter((s) => s.done).length,
                  n: sets.length,
                })}
          </span>
        </span>
        <button
          className={`pill-btn${theirs ? '' : ' filled'}`}
          type="button"
          aria-label={
            theirs
              ? t('draftAsk.carryOnWithOnAnother', { name })
              : t('draftAsk.carryOnWithOnThis', { name })
          }
          onClick={() => {
            pickDraft(theirs);
            onCarryOn?.();
          }}
        >
          {t('draftAsk.carryOn')}
        </button>
      </div>
    );
  };
  return (
    <dialog ref={ref} className="sheet" aria-labelledby="sheet-title" onCancel={askLater}>
      <h2 id="sheet-title">{t('draftAsk.twoWorkoutsInProgress')}</h2>
      <p>{t('draftAsk.pickTheOneToCarry')}</p>
      <div className="list draft-pick">
        {row(ask.mine, false)}
        {row(ask.theirs, true)}
      </div>
    </dialog>
  );
}

function Late({ ask }) {
  const ref = useModal();

  return (
    <dialog ref={ref} className="sheet" aria-labelledby="sheet-title" onCancel={askLater}>
      <h2 id="sheet-title">
        {t(ask.finished ? 'draftAsk.alreadyFinished' : 'draftAsk.alreadyDiscarded', {
          name: ask.name || t('draftAsk.yourWorkout'),
        })}
      </h2>
      <p>
        {t(ask.finished ? 'draftAsk.youFinishedIt' : 'draftAsk.youDiscardedIt', { n: ask.sets })}
      </p>
      <div className="sheet-actions">
        <button className="pill-btn" type="button" onClick={() => settleLate(false)}>
          {t('draftAsk.leaveOut', { n: ask.sets })}
        </button>
        <button className="pill-btn filled" type="button" onClick={() => settleLate(true)}>
          {t('draftAsk.keep', { n: ask.sets })}
        </button>
      </div>
    </dialog>
  );
}
