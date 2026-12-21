import { useState } from 'react';
import { register } from './api';
import Captcha from './Captcha';
import EmailField from './EmailField';
import ErrorMsg from './ErrorMsg';
import Field from './Field';
import FieldError from './FieldError';
import NewPasswordField from './NewPasswordField';
import PolicyLink from './PolicyLink';
import { digits } from './numberInput';
import useCaptcha from './useCaptcha';
import useFieldError from './useFieldError';
import useSubmit from './useSubmit';

// The three boxes as YYYY-MM-DD, and what's wrong with them ('' = nothing). Repnetic is for people
// aged 16 and over (the privacy policy's Age section); the API checks it again
function birthDateCheck(day, month, year) {
  if (!day || !month || !year) return { error: 'Enter your date of birth.' };
  const d = new Date(Date.UTC(+year, month - 1, +day));
  const now = new Date();
  const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  const real =
    year.length === 4 &&
    +year >= 1900 &&
    d.getUTCMonth() === month - 1 &&
    d.getUTCDate() === +day &&
    d <= today;
  if (!real) return { error: 'Enter a real date, like 17 05 1990.' };
  if (Date.UTC(+year + 16, month - 1, +day) > today) {
    return { error: 'You need to be 16 or over to use Repnetic.', wait: false };
  }
  return { date: d.toISOString().slice(0, 10), error: '' };
}

export default function CreateAccountForm({ onBack, initialEmail = '' }) {
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [email, setEmail] = useState(initialEmail);
  const [password, setPassword] = useState('');
  const [day, setDay] = useState('');
  const [month, setMonth] = useState('');
  const [year, setYear] = useState('');
  const birthDate = birthDateCheck(day, month, year);
  // On the year box, the last one typed in; shown under all three
  const dob = useFieldError({
    error: birthDate.error,
    wait: birthDate.wait,
    errorId: 'dob-error',
    describedBy: 'dob-hint',
    onChange: digits(setYear),
  });
  const captcha = useCaptcha();
  const { loading, message, run } = useSubmit();

  function handleSubmit(event) {
    event.preventDefault();
    run(async () => {
      await register(firstName, lastName, email, password, birthDate.date, captcha.take());
      // The API answers the same for an email that's already registered, so don't claim a new account
      onBack(email, 'Thanks for signing up, please check your email to confirm your email');
    });
  }

  return (
    <main className="login-page">
      <form className="login-card" onSubmit={handleSubmit}>
        <div className="plate-dots" aria-hidden="true">
          <i />
          <i />
          <i />
          <i />
        </div>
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

        <fieldset className="field">
          <legend>Date of birth</legend>
          <div className="field-pair dob">
            <input
              aria-label="Day"
              placeholder="DD"
              inputMode="numeric"
              autoComplete="bday-day"
              maxLength={2}
              value={day}
              onChange={digits(setDay)}
            />
            <input
              aria-label="Month"
              placeholder="MM"
              inputMode="numeric"
              autoComplete="bday-month"
              maxLength={2}
              value={month}
              onChange={digits(setMonth)}
            />
            <input
              aria-label="Year"
              placeholder="YYYY"
              inputMode="numeric"
              autoComplete="bday-year"
              maxLength={4}
              value={year}
              {...dob.props}
            />
          </div>
          <FieldError id="dob-error" shown={dob.shown}>
            {birthDate.error}
          </FieldError>
          <p className="hint" id="dob-hint">
            To check you&apos;re 16 or over, and to work out your calorie target.
          </p>
        </fieldset>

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
        <p className="hint legal-line">
          By creating an account, you agree to our <PolicyLink page="terms">Terms</PolicyLink> and{' '}
          <PolicyLink page="privacy">Privacy policy</PolicyLink>.
        </p>

        <button className="link-btn" type="button" onClick={() => onBack()} disabled={loading}>
          Back to login
        </button>

        <Captcha key={captcha.tries} onToken={captcha.setToken} message={message} />
      </form>
    </main>
  );
}
