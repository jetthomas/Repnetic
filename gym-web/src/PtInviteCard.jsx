import { answerCoach, getMyCoach } from './api';
import ErrorMsg from './ErrorMsg';
import useLoad from './useLoad';
import useSubmit from './useSubmit';

// A PT's invite, at the top of the dashboard until it's answered. It says what Accept gives away.
// `invites` when App has them already (its /me/coach answer); otherwise the card asks
export default function PtInviteCard({ token, invites, onChanged }) {
  const { data, error, reload } = useLoad(
    () => (invites ? null : getMyCoach(token)),
    [token, invites],
    'my-coach',
  );
  const { loading, message, run } = useSubmit();
  const answer = (id, action) =>
    run(async () => {
      await answerCoach(token, id, action);
      if (!invites) reload(); // another invite may still be waiting
      onChanged(); // asks App again: the card goes, and Accept brings the PT tab
    });
  return (
    <>
      <ErrorMsg>{message || error}</ErrorMsg>
      {(invites ?? data?.invites ?? []).map((invite) => (
        <section className="card pt-invite" key={invite.id} aria-labelledby={`invite-${invite.id}`}>
          <h2 id={`invite-${invite.id}`} className="section-title">
            {invite.name} wants to be your PT
          </h2>
          <p className="row-sub">
            If you accept, they’ll see your workouts, food log and weigh-ins, and can change your
            routines and calorie targets. Your water, body measurements and profile photo stay
            private. You can end it at any time from the PT tab.
          </p>
          <div className="card-actions">
            <button
              className="outline-btn"
              type="button"
              disabled={loading}
              onClick={() => answer(invite.id, 'decline')}
            >
              Decline
            </button>
            <button
              className="pill-btn filled"
              type="button"
              disabled={loading}
              onClick={() => answer(invite.id, 'accept')}
            >
              Accept
            </button>
          </div>
        </section>
      ))}
    </>
  );
}
