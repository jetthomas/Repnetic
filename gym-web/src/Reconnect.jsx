import RetryIn from './RetryIn';
import { reloadFailed, useFailedLoads } from './useLoad';
import { t } from './text';

// Floats over the page while something on it couldn't load because nothing answered (no signal, or the
// server's down). It loads again by itself, so nobody has to
export default function Reconnect() {
  if (!useFailedLoads()) return null;
  return (
    <div className="float-note" role="status">
      <span className="float-note-text">
        <strong>{t('reconnect.cantConnect')}</strong>
        <RetryIn onTry={reloadFailed} />
      </span>
      <button className="rest-btn skip" type="button" onClick={reloadFailed}>
        {t('reconnect.tryNow')}
      </button>
    </div>
  );
}
