import { useState } from 'react';
import { forgotPassword } from './api';
import LoginFoot from './LoginFoot';
import EmailField from './EmailField';
import ErrorMsg from './ErrorMsg';
import useCaptcha from './useCaptcha';
import useSubmit from './useSubmit';
import { t } from './text';

export default function ForgotPasswordForm({ onBack, initialEmail = '' }) {
  const [email, setEmail] = useState(initialEmail);
  const captcha = useCaptcha();
  const { loading, message, run } = useSubmit();

  function handleSubmit(event) {
    event.preventDefault();
    run(async () => {
      await forgotPassword(email, captcha.take());
      // The API answers the same whether or not the email has an account
      onBack(email, t('forgotPasswordForm.ifThatEmailHasAn'));
    });
  }

  return (
    <main className="login-page">
      <form className="login-card" onSubmit={handleSubmit}>
        <h1>{t('forgotPasswordForm.forgotPassword')}</h1>

        <EmailField value={email} onChange={(e) => setEmail(e.target.value)} />

        <ErrorMsg>{message}</ErrorMsg>

        <button className="login-btn" type="submit" disabled={loading}>
          {loading ? t('forgotPasswordForm.sending') : t('forgotPasswordForm.sendResetLink')}
        </button>

        <LoginFoot onBack={onBack} loading={loading} captcha={captcha} message={message} />
      </form>
    </main>
  );
}
