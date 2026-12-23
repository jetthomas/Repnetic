import { Capacitor } from '@capacitor/core';
import RetryIn from './RetryIn';
import useSubmit from './useSubmit';

// On Log in and Sign up while the server is down (useServerDown.js)
export default function ServerDown({ onCheck }) {
  const { loading, run } = useSubmit();
  return (
    <div className="server-down" role="status">
      <strong>Our server is down right now</strong>
      <p className="row-sub">
        You can&apos;t sign up or log in until it&apos;s back.
        {/* The phone apps have no page for them */}
        {!Capacitor.isNativePlatform() && (
          <>
            {' '}
            The <a href="/tools">free calculators</a> still work.
          </>
        )}
      </p>
      <div className="retry-row">
        <button
          className="outline-btn"
          type="button"
          onClick={() => run(onCheck)}
          disabled={loading}
        >
          {loading ? 'Checking…' : 'Check again'}
        </button>
        <RetryIn onTry={onCheck} />
      </div>
    </div>
  );
}
