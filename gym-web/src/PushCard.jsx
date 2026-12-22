import { useState } from 'react';
import ErrorMsg from './ErrorMsg';
import { userIdOf } from './outbox';
import { choosePush, inPhoneApp, onPhone, pushChoice, pushState, turnOnPush } from './push';
import useSubmit from './useSubmit';

// Offers phone notifications beside the messages, until it's answered. The phone's own question comes
// only after Turn on: a no to that one is hard to take back. who: "Sam", or "a client" for a PT
export default function PushCard({ token, who }) {
  const me = userIdOf(token);
  const [state, setState] = useState(() => pushState(me));
  // Nothing to ask someone who has answered, here or in the browser
  const [open, setOpen] = useState(
    () => (state === 'off' || state === 'install') && pushChoice(me) !== 'no',
  );
  const { loading, message, run } = useSubmit();
  if (!open) return null;

  const no = () => {
    choosePush(me, 'no');
    setOpen(false);
  };
  const [title, text] = {
    on: ['Notifications are on', 'You can turn them off in Account, under Preferences.'],
    blocked: inPhoneApp()
      ? [
          'Your phone is blocking notifications',
          'To get them, open your phone’s Settings, then Notifications, then Repnetic, and allow them.',
        ]
      : [
          'Your browser is blocking notifications',
          'To get them, open your browser’s settings for this site and allow notifications.',
        ],
    install: [
      `Know when ${who} writes`,
      'An iPhone only allows this once Repnetic is on your home screen.',
    ],
    off: [
      `Know when ${who} writes`,
      `${onPhone() ? 'Your phone' : 'This computer'} tells you, even with Repnetic closed. It says who wrote, never what they said.`,
    ],
  }[state];

  return (
    <section className="card push-card" aria-labelledby="push-title">
      <div role="status">
        <h2 id="push-title" className="section-title">
          {title}
        </h2>
        <p className="row-sub">{text}</p>
      </div>
      {state === 'install' && (
        <ol>
          <li>Tap the Share button.</li>
          <li>Tap Add to Home Screen.</li>
          <li>Open Repnetic from there and come back to this page.</li>
        </ol>
      )}
      <ErrorMsg>{message}</ErrorMsg>
      <div className="card-actions">
        {state === 'on' || state === 'blocked' ? (
          <button className="outline-btn" type="button" onClick={() => setOpen(false)}>
            Done
          </button>
        ) : (
          <button className="outline-btn" type="button" onClick={no} disabled={loading}>
            Not now
          </button>
        )}
        {state === 'off' && (
          <button
            className="outline-btn"
            type="button"
            onClick={() => run(async () => setState(await turnOnPush(token)))}
            disabled={loading}
          >
            {loading ? 'Turning on…' : 'Turn on'}
          </button>
        )}
      </div>
    </section>
  );
}
