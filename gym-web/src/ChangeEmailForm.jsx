import { useState } from 'react';
import { changeEmail } from './api';
import confirmation from './confirmation';
import EmailField from './EmailField';
import ErrorMsg from './ErrorMsg';
import PasswordInput from './PasswordInput';
import { providerName } from './socialSignIn';
import useSubmit from './useSubmit';
import { t } from './text';

// The Account screen's Email row opens it. It only mails a link to the new address: the email
// changes when that's opened. Confirmed like deleting: the password, or Apple or Google for a member
// who has none (confirmWith)
export default function ChangeEmailForm({ token, hasPassword, confirmWith, onSent }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const { loading, message, run } = useSubmit();

  function handleSubmit(event) {
    event.preventDefault();
    run(async () => {
      const proof = await confirmation(hasPassword, password, confirmWith);
      if (!proof) return; // they closed the sheet
      await changeEmail(token, email, proof);
      onSent(email.trim());
    });
  }

  return (
    <form onSubmit={handleSubmit}>
      <div className="form-grid">
        <EmailField
          id="new-email"
          className={hasPassword ? 'field' : 'field span-2'}
          label={t('changeEmailForm.newEmailAddress')}
          autoComplete="email"
          value={email}
          maxLength={256}
          onChange={(e) => setEmail(e.target.value)}
        />
        {hasPassword && (
          <div className="field">
            <label htmlFor="email-password">{t('changeEmailForm.password')}</label>
            <PasswordInput
              id="email-password"
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </div>
        )}
      </div>
      <ErrorMsg>{message}</ErrorMsg>
      <div className="panel-actions">
        <p className="hint">
          {!hasPassword
            ? t('changeEmailForm.wellEmailALinkTo', { provider: providerName(confirmWith) })
            : t('changeEmailForm.wellEmailALinkTo2')}
        </p>
        <button className="pill-btn filled" type="submit" disabled={loading}>
          {loading ? t('changeEmailForm.sending') : t('changeEmailForm.sendLink')}
        </button>
      </div>
    </form>
  );
}
