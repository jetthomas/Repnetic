import { useState } from 'react';
import { reactivateAccount } from './api';
import Captcha from './Captcha';
import EmailField from './EmailField';
import ErrorMsg from './ErrorMsg';
import PasswordInput from './PasswordInput';
import { captchaOn } from './turnstile';
import useSubmit from './useSubmit';

export default function ReactivateAccountForm({ onBack, initialEmail = '' }) {
  const [email, setEmail] = useState(initialEmail);
  const [password, setPassword] = useState('');
  const [captcha, setCaptcha] = useState('');
  const [tries, setTries] = useState(0);
  const { loading, message, run } = useSubmit();

  function handleSubmit(event) {
    event.preventDefault();
    run(async () => {
      if (captchaOn && !captcha)
        throw new Error("Checking you're not a robot… try again in a moment.");
      // A token works once: whatever the answer, the next try needs a new one
      setTries((n) => n + 1);
      await reactivateAccount(email, password, captcha);
      onBack(email, 'Account reactivated. Log in to continue.');
    });
  }

  return (
    <main className="login-page">
      <form className="login-card" onSubmit={handleSubmit}>
        <h1>Reactivate account</h1>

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
        </div>

        <ErrorMsg>{message}</ErrorMsg>

        <button className="login-btn" type="submit" disabled={loading}>
          {loading ? 'Reactivating…' : 'Reactivate account'}
        </button>

        <button className="link-btn" type="button" onClick={() => onBack()} disabled={loading}>
          Back to login
        </button>

        <Captcha key={tries} onToken={setCaptcha} />
      </form>
    </main>
  );
}
