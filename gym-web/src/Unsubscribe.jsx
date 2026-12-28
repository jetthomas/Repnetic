import { useState } from 'react';
import { unsubscribe } from './api';
import EmailField from './EmailField';
import ErrorMsg from './ErrorMsg';
import { SupportMail } from './LegalPage';
import rich from './rich';
import { t } from './text';
import usePageTitle from './usePageTitle';
import useSubmit from './useSubmit';

// /unsubscribe, linked at the end of every marketing email. Asks for the address and nothing else: they
// may have no account
export default function Unsubscribe() {
  const [email, setEmail] = useState('');
  const [done, setDone] = useState(false);
  const { loading, message, run } = useSubmit();
  usePageTitle(t('unsubscribe.unsubscribe'));

  if (done) {
    return (
      <section className="card policy">
        {/* The form has gone, so a screen reader goes on from here */}
        <h2 tabIndex={-1} ref={(h2) => h2?.focus({ preventScroll: true })}>
          {t('unsubscribe.youreUnsubscribed')}
        </h2>
        <p>{rich('unsubscribe.weWontSendMarketing', [<strong />], { email: email.trim() })}</p>
        <p>{t('unsubscribe.ifYouHaveAnAccount')}</p>
      </section>
    );
  }

  return (
    <section className="card policy">
      <p>{t('unsubscribe.stopMarketingEmailsFrom')}</p>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          run(async () => {
            await unsubscribe(email);
            setDone(true);
          });
        }}
      >
        <EmailField
          autoComplete="email"
          maxLength={256}
          value={email}
          onChange={(e) => setEmail(e.target.value)}
        />
        <ErrorMsg>{message}</ErrorMsg>
        <button className="login-btn" type="submit" disabled={loading}>
          {loading ? t('unsubscribe.unsubscribing') : t('unsubscribe.unsubscribe')}
        </button>
      </form>
      <p>{rich('unsubscribe.orEmail', [<SupportMail />])}</p>
    </section>
  );
}
