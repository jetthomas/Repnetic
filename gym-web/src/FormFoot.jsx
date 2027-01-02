import { t } from './text';

// The buttons under a form that makes or changes one thing: save, delete, cancel. save, remove: what the
// first two say; `onDelete` only for one that's saved already
export default function FormFoot({ loading, save, remove, onDelete, onCancel }) {
  return (
    <>
      <button className="login-btn" type="submit" disabled={loading}>
        {loading ? t('formFoot.saving') : save}
      </button>
      {onDelete && (
        <button className="link-btn danger" type="button" onClick={onDelete} disabled={loading}>
          {remove}
        </button>
      )}
      <button className="link-btn" type="button" onClick={onCancel} disabled={loading}>
        {t('formFoot.cancel')}
      </button>
    </>
  );
}
