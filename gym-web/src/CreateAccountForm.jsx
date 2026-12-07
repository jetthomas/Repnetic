import { useState } from 'react';
import { register } from './api';
import Captcha from './Captcha';
import EmailField from './EmailField';
import ErrorMsg from './ErrorMsg';
import Field from './Field';
import NewPasswordField from './NewPasswordField';
import { captchaOn } from './turnstile';
import useSubmit from './useSubmit';

export default function CreateAccountForm({ onBack, initialEmail = '' }) {
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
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
      await register(firstName, lastName, email, password, captcha);
      // The API answers the same for an email that's already registered, so don't claim a new account
      onBack(email, 'Thanks for signing up, please check your email to confirm your email');
    });
  }

  return (
    <main className="login-page">
      <form className="login-card" onSubmit={handleSubmit}>
        <h1>Create account</h1>

        <Field
          id="firstName"
          label="First name"
          error={firstName.trim() ? '' : 'Enter your first name.'}
          name="firstName"
          autoComplete="given-name"
          value={firstName}
          maxLength={100}
          onChange={(e) => setFirstName(e.target.value)}
          required
        />

        <Field
          id="lastName"
          label="Last name"
          error={lastName.trim() ? '' : 'Enter your last name.'}
          name="lastName"
          autoComplete="family-name"
          value={lastName}
          maxLength={100}
          onChange={(e) => setLastName(e.target.value)}
          required
        />

        <EmailField value={email} maxLength={256} onChange={(e) => setEmail(e.target.value)} />

        <NewPasswordField
          id="password"
          label="Password"
          name="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />

        <ErrorMsg>{message}</ErrorMsg>

        <button className="login-btn" type="submit" disabled={loading}>
          {loading ? 'Creating account…' : 'Create account'}
        </button>

        <button className="link-btn" type="button" onClick={() => onBack()} disabled={loading}>
          Back to login
        </button>

        <Captcha key={tries} onToken={setCaptcha} />
      </form>
    </main>
  );
}
