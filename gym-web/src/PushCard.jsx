import { useState } from 'react';
import ErrorMsg from './ErrorMsg';
import { userIdOf } from './outbox';
import { choosePush, inPhoneApp, onPhone, pushChoice, pushState, turnOnPush } from './push';
import useSubmit from './useSubmit';
import { t } from './text';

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
    on: [t('pushCard.notificationsAreOn'), t('pushCard.youCanTurnThemOff')],
    blocked: inPhoneApp()
      ? [t('pushCard.yourPhoneIsBlockingNotifications'), t('pushCard.toGetThemOpenYour')]
      : [t('pushCard.yourBrowserIsBlockingNotifications'), t('pushCard.toGetThemOpenYour2')],
    install: [t('pushCard.knowWhenWrites', { who }), t('pushCard.anIphoneOnlyAllowsThis')],
    off: [
      t('pushCard.knowWhenWrites', { who }),
      onPhone() ? t('pushCard.yourPhoneTellsYouEven') : t('pushCard.thisComputerTellsYouEven'),
    ],
  }[state];

  return (
    <section className="card push-card" aria-labelledby="push-title">
      <div role="status">
        <h2 id="push-title" className="section-title">
          {title}
        </h2>
        <p className="row-sub explain">{text}</p>
      </div>
      {state === 'install' && (
        <ol>
          <li>{t('pushCard.tapTheShareButton')}</li>
          <li>{t('pushCard.tapAddToHomeScreen')}</li>
          <li>{t('pushCard.openRepneticFromThereAnd')}</li>
        </ol>
      )}
      <ErrorMsg>{message}</ErrorMsg>
      <div className="card-actions">
        {state === 'on' || state === 'blocked' ? (
          <button className="outline-btn" type="button" onClick={() => setOpen(false)}>
            {t('pushCard.done')}
          </button>
        ) : (
          <button className="outline-btn" type="button" onClick={no} disabled={loading}>
            {t('pushCard.notNow')}
          </button>
        )}
        {state === 'off' && (
          <button
            className="outline-btn"
            type="button"
            onClick={() => run(async () => setState(await turnOnPush(token)))}
            disabled={loading}
          >
            {loading ? t('pushCard.turningOn') : t('pushCard.turnOn')}
          </button>
        )}
      </div>
    </section>
  );
}
