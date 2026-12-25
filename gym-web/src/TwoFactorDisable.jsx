import { useState } from 'react';
import { disable2fa } from './api';
import ErrorMsg from './ErrorMsg';
import PasswordInput from './PasswordInput';
import TotpField from './TotpField';
import useSubmit from './useSubmit';
import { t } from './text';

// The Account screen's two-factor row opens it with "Turn off", and its Cancel closes it
export default function TwoFactorDisable({ token, onDisabled }) {
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const { loading, message, run } = useSubmit();

  function handleSubmit(event) {
    event.preventDefault();
    run(async () => {
      await disable2fa(token, password, code);
      // Turning 2FA off signs out every session, this one included
      onDisabled();
    });
  }

  return (
    <form onSubmit={handleSubmit}>
      <div className="field">
        <label htmlFor="disable-password">{t('twoFactorDisable.password')}</label>
        <PasswordInput
          id="disable-password"
          autoComplete="current-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
      </div>
      <TotpField id="disable-code" value={code} onChange={setCode} />
      <ErrorMsg>{message}</ErrorMsg>
      <button className="login-btn" type="submit" disabled={loading}>
        {loading ? t('twoFactorDisable.checking') : t('twoFactorDisable.turnOffTwoFactor')}
      </button>
    </form>
  );
}
