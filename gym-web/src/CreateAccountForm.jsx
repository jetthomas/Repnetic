import { useState } from 'react';
import { register, socialLogin } from './api';
import { PlateDots } from './Brand';
import birthDateCheck from './birthDate';
import BirthDateField from './BirthDateField';
import LoginFoot from './LoginFoot';
import EmailField from './EmailField';
import ErrorMsg from './ErrorMsg';
import NameFields from './NameFields';
import { Mail } from './icons';
import NewPasswordField from './NewPasswordField';
import PolicyLink from './PolicyLink';
import ServerDown from './ServerDown';
import SocialButtons from './SocialButtons';
import { signInWith, socialProviders } from './socialSignIn';
import useCaptcha from './useCaptcha';
import useServerDown from './useServerDown';
import useSubmit from './useSubmit';

// onLoggedIn: as LoginForm's, for Apple or Google, which sign them straight in
export default function CreateAccountForm({ onBack, onLoggedIn, initialEmail = '' }) {
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [email, setEmail] = useState(initialEmail);
  const [password, setPassword] = useState('');
  const [born, setBorn] = useState({ day: '', month: '', year: '' });
  const [sent, setSent] = useState(false); // signed up: now the link in their inbox
  const captcha = useCaptcha();
  const [down, checkServer] = useServerDown();
  const { loading, message, run } = useSubmit();

  // Someone who already has an account may need a code, their password or to reactivate it: Log in
  // asks for those
  function handleSocial(provider) {
    run(async () => {
      const proof = await signInWith(provider);
      if (!proof) return; // they closed the sheet
      const remember = true; // as Log in starts
      try {
        const result = await socialLogin({ ...proof, remember, reactivate: false });
        if (result.challenge)
          onBack('', 'You already have an account. Log in here, then enter your code.');
        else onLoggedIn({ ...result, remember });
      } catch (err) {
        if (err.status === 403)
          onBack('', 'Your account is deactivated. Log in here to reactivate it.');
        else if (err.status === 409)
          onBack('', 'You already have an account with a password. Log in with it here.');
        else throw err;
      }
    });
  }

  function handleSubmit(event) {
    event.preventDefault();
    run(async () => {
      await register(
        firstName,
        lastName,
        email,
        password,
        birthDateCheck(born).date,
        captcha.take(),
      );
      // The API answers the same for an email that's already registered, so don't claim a new account
      setSent(true);
      window.scrollTo(0, 0);
    });
  }

  if (sent) {
    return (
      <main className="login-page">
        <div className="login-card inbox">
          <PlateDots />
          {/* The form has gone, so a screen reader goes on from here */}
          <h1 tabIndex={-1} ref={(h1) => h1?.focus({ preventScroll: true })}>
            Check your email
          </h1>
          <span className="inbox-icon">
            <Mail size={30} />
          </span>
          <p>
            We sent a link to <strong>{email}</strong>
          </p>
          <p className="hint">Open it to finish making your account.</p>
          <button
            className="login-btn"
            type="button"
            onClick={() => onBack(email, 'Open the link we emailed you first, then log in.')}
          >
            Go to log in
          </button>
          <button className="link-btn" type="button" onClick={() => setSent(false)}>
            Wrong address? Change it
          </button>
          <div className="inbox-help">
            <h2>Nothing after a few minutes?</h2>
            <p className="hint">
              Look in your spam folder. Or log in with the password you just chose, and we&apos;ll
              send a new link.
            </p>
          </div>
        </div>
      </main>
    );
  }

  return (
    <main className="login-page">
      <form className="login-card" onSubmit={handleSubmit}>
        <PlateDots />
        <h1>Create account</h1>
        {down && <ServerDown onCheck={checkServer} />}

        {socialProviders.length > 0 && (
          <div className="social-login first">
            <SocialButtons onPick={handleSocial} disabled={loading || down} />
            <p className="or">or use your email</p>
          </div>
        )}

        <div className="field-pair">
          <NameFields
            first={firstName}
            last={lastName}
            onFirst={setFirstName}
            onLast={setLastName}
          />
        </div>

        <BirthDateField value={born} onChange={setBorn} />

        <EmailField value={email} maxLength={256} onChange={(e) => setEmail(e.target.value)} />

        <NewPasswordField
          id="password"
          label="Password"
          name="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />

        <ErrorMsg>{message}</ErrorMsg>

        <button className="login-btn" type="submit" disabled={loading || down}>
          {loading ? 'Creating account…' : 'Create account'}
        </button>
        <p className="hint legal-line">
          By creating an account, you agree to our <PolicyLink page="terms">Terms</PolicyLink> and{' '}
          <PolicyLink page="privacy">Privacy policy</PolicyLink>.
        </p>

        <LoginFoot onBack={onBack} loading={loading} captcha={captcha} message={message} />
      </form>
    </main>
  );
}
