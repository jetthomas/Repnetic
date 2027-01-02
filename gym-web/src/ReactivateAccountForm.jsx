import { useState } from 'react';
import { reactivateAccount } from './api';
import LoginFoot from './LoginFoot';
import EmailField from './EmailField';
import ErrorMsg from './ErrorMsg';
import PasswordField from './PasswordField';
import useCaptcha from './useCaptcha';
import useSubmit from './useSubmit';
import { t } from './text';

export default function ReactivateAccountForm({ onBack, initialEmail = '' }) {
  const [email, setEmail] = useState(initialEmail);
  const [password, setPassword] = useState('');
  const captcha = useCaptcha();
  const { loading, message, run } = useSubmit();

  function handleSubmit(event) {
    event.preventDefault();
    run(async () => {
      await reactivateAccount(email, password, captcha.take());
      onBack(email, t('reactivateAccountForm.accountReactivatedLogInTo'));
    });
  }

  return (
    <main className="login-page">
      <form className="login-card" onSubmit={handleSubmit}>
        <h1>{t('reactivateAccountForm.reactivateAccount')}</h1>

        <EmailField value={email} onChange={(e) => setEmail(e.target.value)} />

        <PasswordField id="password" value={password} onChange={setPassword} name="password" />

        <ErrorMsg>{message}</ErrorMsg>

        <button className="login-btn" type="submit" disabled={loading}>
          {loading
            ? t('reactivateAccountForm.reactivating')
            : t('reactivateAccountForm.reactivateAccount')}
        </button>

        <LoginFoot onBack={onBack} loading={loading} captcha={captcha} message={message} />
      </form>
    </main>
  );
}
