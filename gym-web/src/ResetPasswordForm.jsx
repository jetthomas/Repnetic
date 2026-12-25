import { useState } from 'react';
import { resetPassword } from './api';
import ErrorMsg from './ErrorMsg';
import NewPasswordField from './NewPasswordField';
import TotpField from './TotpField';
import useSubmit from './useSubmit';
import { t } from './text';

export default function ResetPasswordForm({ token, onBack }) {
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  // A "Forgot password?" link on a 2FA account also needs the current code
  const [needCode, setNeedCode] = useState(false);
  const { loading, message, run } = useSubmit();

  function handleSubmit(event) {
    event.preventDefault();
    run(async () => {
      try {
        await resetPassword(token, password, needCode ? code : undefined);
      } catch (err) {
        if (err.status === 401) setNeedCode(true);
        throw err;
      }
      onBack(undefined, t('resetPasswordForm.passwordUpdatedLogInWith'));
    });
  }

  return (
    <main className="login-page">
      <form className="login-card" onSubmit={handleSubmit}>
        <h1>{t('resetPasswordForm.newPassword')}</h1>

        <NewPasswordField
          id="password"
          label={t('resetPasswordForm.newPassword')}
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />

        {needCode && <TotpField id="code" value={code} onChange={setCode} autoFocus />}

        <ErrorMsg>{message}</ErrorMsg>

        <button className="login-btn" type="submit" disabled={loading}>
          {loading ? t('resetPasswordForm.saving') : t('resetPasswordForm.saveNewPassword')}
        </button>

        <button className="link-btn" type="button" onClick={() => onBack()} disabled={loading}>
          {t('resetPasswordForm.backToLogin')}
        </button>
      </form>
    </main>
  );
}
