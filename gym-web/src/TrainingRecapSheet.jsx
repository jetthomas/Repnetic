import TrainingRecap from './TrainingRecap.jsx';
import useModal from './useModal';

// The workout-page button opens the same recap in the app's standard bottom sheet.
export default function TrainingRecapSheet({ workouts, onClose }) {
  const ref = useModal();

  return (
    <dialog
      ref={ref}
      className="card-sheet"
      aria-label="Weekly training recap"
      onCancel={onClose}
    >
      <TrainingRecap workouts={workouts} />
      <div className="sheet-actions">
        <button className="pill-btn filled" type="button" onClick={onClose}>
          Done
        </button>
      </div>
    </dialog>
  );
}
