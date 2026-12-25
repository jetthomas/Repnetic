import { useId } from 'react';
import useModal, { closeOnBackdrop } from './useModal';
import { t } from './text';

// The exercise's machine is taken: what to do instead (standInsFor in splits.js), or any other from the
// library (Pick another)
export default function SwapSheet({ exercise, standIns, onPick, onOther, onClose }) {
  const ref = useModal();
  const id = useId();
  return (
    <dialog
      ref={ref}
      className="sheet"
      aria-labelledby={id}
      // Tapping outside closes it
      closedby="any"
      onCancel={onClose}
      onClick={closeOnBackdrop(onClose)}
    >
      <div className="section-head split-head">
        <h2 id={id}>{t('swapSheet.swap', { name: exercise.name })}</h2>
        <button className="pill-btn" type="button" onClick={onClose}>
          {t('swapSheet.close')}
        </button>
      </div>
      <p>{t('swapSheet.forThisWorkoutOnly')}</p>
      <div className="group exercise-list">
        {standIns.map((e) => (
          <button className="row" type="button" key={e.id} onClick={() => onPick(e)}>
            {e.name}
          </button>
        ))}
      </div>
      <div className="sheet-actions">
        <button className="pill-btn" type="button" onClick={onOther}>
          {t('swapSheet.pickAnother')}
        </button>
      </div>
    </dialog>
  );
}
