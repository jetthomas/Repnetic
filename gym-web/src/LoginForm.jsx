import { useState } from 'react';
import { login, socialLogin, verify2fa } from './api';
import Brand, { PlateDots } from './Brand';
import Captcha from './Captcha';
import EmailField from './EmailField';
import ErrorMsg from './ErrorMsg';
import Notice from './Notice';
import PasswordInput from './PasswordInput';
import ServerDown from './ServerDown';
import SocialButtons from './SocialButtons';
import { providerName, signInWith, socialProviders } from './socialSignIn';
import TotpField from './TotpField';
import useCaptcha from './useCaptcha';
import useServerDown from './useServerDown';
import useSubmit from './useSubmit';
import { t } from './text';
import rich from './rich';

// onLoggedIn gets the API's answer as it is (accessToken, isAdmin, twoFactor, lastLogin,
// failedSince) and whether to stay logged in
export default function LoginForm({
  onLoggedIn,
  onCreateAccount,
  onReactivateAccount,
  onForgotPassword,
  initialEmail = '',
  notice = '',
  appLink = false,
  onHome,
}) {
  const [email, setEmail] = useState(initialEmail);
  const [password, setPassword] = useState('');
  const [challenge, setChallenge] = useState(null);
  const [code, setCode] = useState('');
  const captcha = useCaptcha();
  const [down, checkServer] = useServerDown();
  const { loading, message, setMessage, run } = useSubmit();
  const [deactivated, setDeactivated] = useState(false);
  const [remember, setRemember] = useState(true);
  // The last Apple or Google sign-in when it hit a deactivated account: Reactivate sends it again
  const [socialProof, setSocialProof] = useState(null);
  // The last Apple or Google sign-in when its email already has a password (409): linking it to that
  // account needs the password, so "Add ... and log in" sends it again with the one typed above
  const [linkProof, setLinkProof] = useState(null);

  // A challenge means 2FA is on: the code form takes over, as after a password
  function signedIn(result) {
    if (result.challenge) {
      setChallenge(result.challenge);
    } else {
      onLoggedIn({ ...result, remember });
    }
  }

  function handleLogin(event) {
    event.preventDefault();
    run(async () => {
      setDeactivated(false);
      setSocialProof(null);
      setLinkProof(null);
      const token = captcha.take();
      try {
        signedIn(await login(email, password, remember, token));
      } catch (err) {
        setDeactivated(err.status === 403); // the API answers 403 only for a deactivated account
        throw err;
      }
    });
  }

  // reactivate: send the sign-in that found the account deactivated again, switching it back on.
  // linking: send the sign-in that needed the account's password again, with that password
  function handleSocial(provider, { reactivate = false, linking = false } = {}) {
    run(async () => {
      setDeactivated(false);
      const proof = reactivate ? socialProof : linking ? linkProof : await signInWith(provider);
      if (!proof) return; // they closed the sheet
      setLinkProof(null);
      try {
        signedIn(
          await socialLogin({ ...proof, remember, reactivate, ...(linking && { password }) }),
        );
      } catch (err) {
        if (err.status === 403) {
          setSocialProof(proof);
          setDeactivated(true);
        }
        // 409 = asks for the password; 401 while linking = a wrong one, so they can try again
        if (err.status === 409 || (linking && err.status === 401)) setLinkProof(proof);
        throw err;
      }
    });
  }

  function handleCode(event) {
    event.preventDefault();
    run(async () => {
      try {
        const result = await verify2fa(challenge, code, remember);
        onLoggedIn({ ...result, remember });
      } catch (err) {
        // 401 = the 5-minute challenge ran out, so start over from the password
        if (err.status === 401) {
          setChallenge(null);
          setCode('');
        }
        throw err; // useSubmit shows the message
      }
    });
  }

  if (challenge) {
    return (
      <main className="login-page">
        <form key="code" className="login-card" onSubmit={handleCode}>
          <h1>{t('loginForm.enterYourCode')}</h1>
          <TotpField
            id="code"
            value={code}
            // Typing (or switching to a recovery code) clears the last attempt's error
            onChange={(v) => {
              setCode(v);
              setMessage('');
            }}
            autoFocus
          />
          <ErrorMsg>{message}</ErrorMsg>
          <button className="login-btn" type="submit" disabled={loading}>
            {loading ? t('loginForm.checking') : t('loginForm.enterCode')}
          </button>
          <button
            className="link-btn"
            type="button"
            onClick={() => {
              setChallenge(null);
              setCode('');
              setMessage('');
            }}
            disabled={loading}
          >
            {t('loginForm.back')}
          </button>
        </form>
      </main>
    );
  }

  return (
    <main className="login-page">
      <form key="password" className="login-card" onSubmit={handleLogin}>
        {onHome ? (
          <button className="home-link" type="button" onClick={onHome}>
            <Brand />
          </button>
        ) : (
          <Brand />
        )}
        {/* A visitor from a shared link learns what the app is before being asked to log in */}
        <p className="login-pitch">{t('loginForm.logYourWorkoutsAndCalories')}</p>
        <PlateDots />
        <h1>{t('loginForm.logIn')}</h1>
        {down && <ServerDown onCheck={checkServer} />}
        <EmailField value={email} onChange={(e) => setEmail(e.target.value)} />

        <div className="field">
          <label htmlFor="password">{t('loginForm.password')}</label>
          <PasswordInput
            id="password"
            name="password"
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
          <button
            className="link-btn"
            type="button"
            onClick={() => onForgotPassword(email)}
            disabled={loading}
          >
            {t('loginForm.forgotPassword')}
          </button>
        </div>

        <label className="check">
          <input
            type="checkbox"
            checked={remember}
            onChange={(e) => setRemember(e.target.checked)}
          />
          {t('loginForm.stayLoggedInFor30')}
        </label>

        {message ? (
          <>
            <ErrorMsg>{message}</ErrorMsg>
            {deactivated && (
              <button
                className="link-btn"
                type="button"
                onClick={() =>
                  socialProof
                    ? handleSocial(socialProof.provider, { reactivate: true })
                    : onReactivateAccount(email)
                }
                disabled={loading}
              >
                {t('loginForm.reactivateAccount')}
              </button>
            )}
            {linkProof && (
              <button
                className="link-btn"
                type="button"
                onClick={() => handleSocial(linkProof.provider, { linking: true })}
                disabled={loading || !password}
              >
                {t('loginForm.addAndLogIn', { provider: providerName(linkProof.provider) })}
              </button>
            )}
          </>
        ) : (
          <>
            <Notice>{notice}</Notice>
            {notice && appLink && (
              <a className="outline-btn" href="repnetic://open">
                {t('loginForm.openTheApp')}
              </a>
            )}
          </>
        )}

        <button className="login-btn" type="submit" disabled={loading || down}>
          {loading ? t('loginForm.loggingIn') : t('loginForm.logIn')}
        </button>

        {socialProviders.length > 0 && (
          <div className="social-login">
            <p className="or">{t('loginForm.or')}</p>
            <SocialButtons onPick={handleSocial} disabled={loading || down} />
          </div>
        )}

        <button
          className="link-btn"
          type="button"
          onClick={() => onCreateAccount(email)}
          disabled={loading}
        >
          {t('loginForm.newHereCreateAnAccount')}
        </button>
        <p className="hint legal-line">
          {rich('loginForm.byContinuingYouAgreeTo', [<a href="/terms" />, <a href="/privacy" />])}
        </p>

        <Captcha key={captcha.tries} onToken={captcha.setToken} message={message} />
      </form>
    </main>
  );
}
