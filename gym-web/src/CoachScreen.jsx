import { useState } from 'react';
import { answerCoach, getMyCoach } from './api';
import ConfirmDialog from './ConfirmDialog';
import ErrorMsg from './ErrorMsg';
import Skeleton from './Skeleton';
import useLoad from './useLoad';
import useSubmit from './useSubmit';
import { shortDate } from './week';

// A member's PT: who, since when, what they can see, and End. The chat goes here in phase 3
export default function CoachScreen({ token, onEnded }) {
  const { data, error, setData } = useLoad(() => getMyCoach(token), [token], 'my-coach');
  const [ending, setEnding] = useState(false);
  const { loading, message, run } = useSubmit();
  const pt = data?.active;
  return (
    <main className="admin-content">
      <div className="page-head">
        <h1 className="page-title">{pt ? pt.name : 'Your PT'}</h1>
        {pt && <p className="row-sub">Your PT since {shortDate(pt.since)}</p>}
      </div>
      {data === undefined && !error && <Skeleton cards={1} />}
      <ErrorMsg>{error}</ErrorMsg>
      {pt && (
        <section className="card hero" aria-labelledby="pt-sees">
          <div className="section-head split-head">
            <h2 id="pt-sees" className="section-title">
              What they can see
            </h2>
            <button
              className="ghost-btn danger"
              type="button"
              onClick={() => setEnding(true)}
              disabled={loading}
            >
              End coaching
            </button>
          </div>
          <p className="row-sub">
            Your workouts, food log and weigh-ins. They can change your routines and calorie
            targets. Your water, body measurements and profile photo stay private.
          </p>
          <ErrorMsg>{message}</ErrorMsg>
        </section>
      )}
      {ending && pt && (
        <ConfirmDialog
          title={`Stop being coached by ${pt.name}?`}
          body="They’ll stop seeing your workouts and food, and won’t be able to invite you again. Routines they made stay yours."
          confirmLabel="End"
          danger
          // The dialog closes first, so a failure shows on the page, not behind the dialog
          onConfirm={() => {
            setEnding(false);
            run(async () => {
              await answerCoach(token, pt.id, 'end');
              setData((d) => ({ ...d, active: null })); // ended, whatever the profile says next
              onEnded(); // hasPt goes false, so the PT tab goes and App shows the dashboard
            });
          }}
          onCancel={() => setEnding(false)}
        />
      )}
    </main>
  );
}
