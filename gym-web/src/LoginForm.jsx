import { useState } from 'react';
import { login, socialLogin, verify2fa } from './api';
import Brand from './Brand';
import Captcha from './Captcha';
import EmailField from './EmailField';
import ErrorMsg from './ErrorMsg';
import Notice from './Notice';
import PasswordInput from './PasswordInput';
import { providerName, signInWith, socialProviders } from './socialSignIn';
import TotpField from './TotpField';
import useCaptcha from './useCaptcha';
import useSubmit from './useSubmit';

// The services' own marks, which their buttons must carry. Apple's takes the text colour
const AppleLogo = () => (
  <svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor" aria-hidden="true">
    <path d="M12.152 6.896c-.948 0-2.415-1.078-3.96-1.04-2.04.027-3.91 1.183-4.961 3.014-2.117 3.675-.546 9.103 1.519 12.09 1.013 1.454 2.208 3.09 3.792 3.039 1.52-.065 2.09-.987 3.935-.987 1.831 0 2.35.987 3.96.948 1.637-.026 2.676-1.48 3.676-2.948 1.156-1.688 1.636-3.325 1.662-3.415-.039-.013-3.182-1.221-3.22-4.857-.026-3.04 2.48-4.494 2.597-4.559-1.429-2.09-3.623-2.324-4.39-2.376-2-.156-3.675 1.09-4.61 1.09zM15.53 3.83c.843-1.012 1.4-2.427 1.245-3.83-1.207.052-2.662.805-3.532 1.818-.78.896-1.454 2.338-1.273 3.714 1.338.104 2.715-.688 3.559-1.701" />
  </svg>
);
const GoogleLogo = () => (
  <svg viewBox="0 0 48 48" width="18" height="18" aria-hidden="true">
    <path
      fill="#EA4335"
      d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
    />
    <path
      fill="#4285F4"
      d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
    />
    <path
      fill="#FBBC05"
      d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
    />
    <path
      fill="#34A853"
      d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
    />
  </svg>
);

// onLoggedIn gets the API's answer as it is (accessToken, isAdmin, twoFactor, lastLogin,
// failedSince) and whether to stay logged in
export default function LoginForm({
  onLoggedIn,
  onCreateAccount,
  onReactivateAccount,
  onForgotPassword,
  initialEmail = '',
  notice = '',
  onHome,
}) {
  const [email, setEmail] = useState(initialEmail);
  const [password, setPassword] = useState('');
  const [challenge, setChallenge] = useState(null);
  const [code, setCode] = useState('');
  const captcha = useCaptcha();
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
          <h1>Enter your code</h1>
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
            {loading ? 'Checking…' : 'Enter code'}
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
            Back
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
        <p className="login-pitch">Log your workouts and calories, and see your progress.</p>
        <div className="plate-dots" aria-hidden="true">
          <i />
          <i />
          <i />
          <i />
        </div>
        <h1>Log in</h1>
        <EmailField value={email} onChange={(e) => setEmail(e.target.value)} />

        <div className="field">
          <label htmlFor="password">Password</label>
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
            Forgot password?
          </button>
        </div>

        <label className="check">
          <input
            type="checkbox"
            checked={remember}
            onChange={(e) => setRemember(e.target.checked)}
          />
          Stay logged in for 30 days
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
                Reactivate account
              </button>
            )}
            {linkProof && (
              <button
                className="link-btn"
                type="button"
                onClick={() => handleSocial(linkProof.provider, { linking: true })}
                disabled={loading || !password}
              >
                Add {providerName(linkProof.provider)} and log in
              </button>
            )}
          </>
        ) : (
          <Notice>{notice}</Notice>
        )}

        <button className="login-btn" type="submit" disabled={loading}>
          {loading ? 'Logging in…' : 'Log in'}
        </button>

        {socialProviders.length > 0 && (
          <div className="social-login">
            <p className="or">or</p>
            {socialProviders.map((provider) => (
              <button
                key={provider}
                // Apple asks for its white button on a dark page; Google's dark style is the outline
                className={provider === 'apple' ? 'login-btn' : 'outline-btn wide'}
                type="button"
                onClick={() => handleSocial(provider)}
                disabled={loading}
              >
                {provider === 'apple' ? <AppleLogo /> : <GoogleLogo />}
                Continue with {providerName(provider)}
              </button>
            ))}
          </div>
        )}

        <button
          className="link-btn"
          type="button"
          onClick={() => onCreateAccount(email)}
          disabled={loading}
        >
          New here? Create an account
        </button>
        <p className="hint legal-line">
          By continuing, you agree to our <a href="/terms">Terms</a> and{' '}
          <a href="/privacy">Privacy policy</a>.
        </p>

        <Captcha key={captcha.tries} onToken={captcha.setToken} message={message} />
      </form>
    </main>
  );
}
