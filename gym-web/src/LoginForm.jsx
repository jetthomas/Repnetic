import { useState } from 'react';
import { login, verify2fa } from './api';
import EmailField from './EmailField';
import ErrorMsg from './ErrorMsg';
import PasswordInput from './PasswordInput';
import TotpField from './TotpField';
import useSubmit from './useSubmit';

export default function LoginForm({
  onLoggedIn,
  onCreateAccount,
  onReactivateAccount,
  onForgotPassword,
  initialEmail = '',
  notice = '',
}) {
  const [email, setEmail] = useState(initialEmail);
  const [password, setPassword] = useState('');
  const [challenge, setChallenge] = useState(null);
  const [code, setCode] = useState('');
  const { loading, message, setMessage, run } = useSubmit();
  const [deactivated, setDeactivated] = useState(false);
  const [remember, setRemember] = useState(true);

  function handleLogin(event) {
    event.preventDefault();
    run(async () => {
      setDeactivated(false);
      try {
        const result = await login(email, password, remember);
        if (result.challenge) {
          setChallenge(result.challenge);
        } else {
          onLoggedIn(
            result.accessToken,
            result.isAdmin,
            false,
            result.lastLogin,
            result.failedSince,
            remember,
          );
        }
      } catch (err) {
        setDeactivated(err.status === 403); // the API answers 403 only for a deactivated account
        throw err;
      }
    });
  }

  function handleCode(event) {
    event.preventDefault();
    run(async () => {
      try {
        const result = await verify2fa(challenge, code, remember);
        onLoggedIn(
          result.accessToken,
          result.isAdmin,
          true,
          result.lastLogin,
          result.failedSince,
          remember,
        );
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
      <div className="login-page">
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
      </div>
    );
  }

  return (
    <div className="login-page">
      <form key="password" className="login-card" onSubmit={handleLogin}>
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
                onClick={() => onReactivateAccount(email)}
                disabled={loading}
              >
                Reactivate account
              </button>
            )}
          </>
        ) : (
          notice && (
            <p className="msg success" role="status">
              {notice}
            </p>
          )
        )}

        <button className="login-btn" type="submit" disabled={loading}>
          {loading ? 'Logging in…' : 'Log in'}
        </button>

        <button
          className="link-btn"
          type="button"
          onClick={() => onCreateAccount(email)}
          disabled={loading}
        >
          New here? Create an account
        </button>
      </form>
    </div>
  );
}
