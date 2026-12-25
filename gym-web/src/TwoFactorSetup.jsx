import { useState } from 'react';
import { setup2fa, confirm2fa } from './api';
import CodeInput from './CodeInput';
import ErrorMsg from './ErrorMsg';
import useSubmit from './useSubmit';
import PasswordInput from './PasswordInput';
import saveFile from './saveFile';
import { t } from './text';
import rich from './rich';

// The Account screen's two-factor row opens it with "Turn on", straight at the password, and its
// Cancel closes it
export default function TwoFactorSetup({ token, onEnabled, onTokenChanged }) {
  const [setup, setSetup] = useState(null);
  const [code, setCode] = useState('');
  const [codes, setCodes] = useState(null); // recovery codes, shown once after turning 2FA on
  const { loading, message, run } = useSubmit();
  const [password, setPassword] = useState('');

  function start(event) {
    event.preventDefault();
    run(async () => setSetup(await setup2fa(token, password)));
  }

  function confirm(event) {
    event.preventDefault();
    run(async () => {
      const result = await confirm2fa(token, code);
      // Turning 2FA on ended the old token; without the new one, the next request (e.g. on
      // switching back from saving the codes) would sign the member out and lose the codes.
      // Checked because an API older than this page doesn't send one
      if (result.accessToken) onTokenChanged(result.accessToken);
      // Not onEnabled() yet: it signs the member out before they've saved the codes
      setCodes(result.codes);
    });
  }

  if (codes) {
    return (
      <div className="recovery-codes">
        <p className="hint">{t('twoFactorSetup.saveTheseCodesEachOne')}</p>
        <pre className="secret-key">{codes.join('\n')}</pre>
        <button
          className="link-btn"
          type="button"
          // A failed save needs no message: the codes are on screen to copy
          onClick={() =>
            saveFile('repnetic-recovery-codes.txt', 'text/plain', codes.join('\n')).catch(() => {})
          }
        >
          {t('twoFactorSetup.download')}
        </button>
        <button className="login-btn" type="button" onClick={onEnabled}>
          {t('twoFactorSetup.iveSavedThem')}
        </button>
      </div>
    );
  }

  if (!setup) {
    return (
      <form onSubmit={start}>
        <p className="hint">{t('twoFactorSetup.enterYourPasswordThenScan')}</p>
        <div className="field">
          <label htmlFor="setup-password">{t('twoFactorSetup.password')}</label>
          <PasswordInput
            id="setup-password"
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </div>
        <ErrorMsg>{message}</ErrorMsg>
        <button className="login-btn" type="submit" disabled={loading}>
          {loading ? t('twoFactorSetup.starting') : t('twoFactorSetup.continue')}
        </button>
      </form>
    );
  }

  return (
    <form onSubmit={confirm}>
      <p className="hint">{t('twoFactorSetup.scanThisWithYourAuthenticator')}</p>
      <img
        className="qr"
        src={`data:image/png;base64,${setup.qr}`}
        alt={t('twoFactorSetup.qrCodeForYourAuthenticator')}
        width="200"
        height="200"
      />
      <p className="hint">
        {rich('twoFactorSetup.cantScanEnterThisKey', [<span className="secret-key" />], {
          list: setup.secret.match(/.{1,4}/g).join(' '),
        })}
      </p>
      <div className="field">
        <label htmlFor="setup-code">{t('twoFactorSetup.n6DigitCode')}</label>
        <CodeInput id="setup-code" value={code} onChange={setCode} />
      </div>
      <ErrorMsg>{message}</ErrorMsg>
      <button className="login-btn" type="submit" disabled={loading}>
        {loading ? t('twoFactorSetup.checking') : t('twoFactorSetup.turnOnTwoFactor')}
      </button>
    </form>
  );
}
