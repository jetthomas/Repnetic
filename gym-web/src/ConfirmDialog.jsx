import useModal from './useModal';
import { t } from './text';

// `busy`: another of the same action is still going, so the yes waits for it (Cancel still works)
export default function ConfirmDialog({
  title,
  body,
  confirmLabel,
  danger,
  busy,
  onConfirm,
  onCancel,
}) {
  const ref = useModal();
  return (
    <dialog ref={ref} className="sheet" aria-labelledby="sheet-title" onCancel={onCancel}>
      <h2 id="sheet-title">{title}</h2>
      <p>{body}</p>
      <div className="sheet-actions">
        <button className="pill-btn" type="button" onClick={onCancel}>
          {t('confirmDialog.cancel')}
        </button>
        <button
          className={`pill-btn filled${danger ? ' danger' : ''}`}
          type="button"
          disabled={busy}
          onClick={onConfirm}
        >
          {confirmLabel}
        </button>
      </div>
    </dialog>
  );
}
