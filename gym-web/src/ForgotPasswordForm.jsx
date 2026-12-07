import { useState } from 'react';
import { forgotPassword } from './api';
import Captcha from './Captcha';
import EmailField from './EmailField';
import ErrorMsg from './ErrorMsg';
import { captchaOn } from './turnstile';
import useSubmit from './useSubmit';

export default function ForgotPasswordForm({ onBack, initialEmail = '' }) {
  const [email, setEmail] = useState(initialEmail);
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
      await forgotPassword(email, captcha);
      // The API answers the same whether or not the email has an account
      onBack(email, "If that email has an account, we've sent a reset link.");
    });
  }

  return (
    <main className="login-page">
      <form className="login-card" onSubmit={handleSubmit}>
        <h1>Forgot password</h1>

        <EmailField value={email} onChange={(e) => setEmail(e.target.value)} />

        <ErrorMsg>{message}</ErrorMsg>

        <button className="login-btn" type="submit" disabled={loading}>
          {loading ? 'Sending…' : 'Send reset link'}
        </button>

        <button className="link-btn" type="button" onClick={() => onBack()} disabled={loading}>
          Back to login
        </button>

        <Captcha key={tries} onToken={setCaptcha} />
      </form>
    </main>
  );
}
