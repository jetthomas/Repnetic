import { t } from './text';

// The Done of a pop-up with one number box in it (WeightCard, MeasurementsCard). With a number typed it
// saves it first, through the box's own `form`, and the card closes once that's saved; a wrong number
// stops it there, as the form's own button does
export default function DoneButton({ form, typed, disabled, onDone }) {
  return (
    <div className="sheet-actions">
      <button
        className="pill-btn filled"
        name="done"
        type={typed ? 'submit' : 'button'}
        form={form}
        onClick={typed ? undefined : onDone}
        disabled={disabled}
      >
        {t('accountScreen.done')}
      </button>
    </div>
  );
}
