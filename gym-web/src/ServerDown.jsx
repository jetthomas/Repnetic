import { Capacitor } from '@capacitor/core';
import RetryIn from './RetryIn';
import useSubmit from './useSubmit';
import { t } from './text';
import rich from './rich';

// On Log in and Sign up while the server is down (useServerDown.js)
export default function ServerDown({ onCheck }) {
  const { loading, run } = useSubmit();
  return (
    <div className="server-down" role="status">
      <strong>{t('serverDown.ourServerIsDownRight')}</strong>
      <p className="row-sub">
        {t('serverDown.youCantSignUpOr')}
        {/* The phone apps have no page for them */}
        {!Capacitor.isNativePlatform() && (
          <> {rich('serverDown.theFreeCalculatorsStillWork', [<a href="/tools" />])}</>
        )}
      </p>
      <div className="retry-row">
        <button
          className="outline-btn"
          type="button"
          onClick={() => run(onCheck)}
          disabled={loading}
        >
          {loading ? t('serverDown.checking') : t('serverDown.checkAgain')}
        </button>
        <RetryIn onTry={onCheck} />
      </div>
    </div>
  );
}
