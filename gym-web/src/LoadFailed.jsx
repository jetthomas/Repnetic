import ErrorMsg from './ErrorMsg';
import { t } from './text';

// A card that couldn't load, and the button to have another go. what: "your records"
export default function LoadFailed({ what, onRetry }) {
  return (
    <>
      <ErrorMsg>{t('loadFailed.couldntLoadCheckYourSignal', { what })}</ErrorMsg>
      <div className="card-actions">
        <button className="outline-btn" type="button" onClick={onRetry}>
          {t('loadFailed.tryAgain')}
        </button>
      </div>
    </>
  );
}
