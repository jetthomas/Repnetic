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
import { t } from './text';
import rich from './rich';

// onLoggedIn: as LoginForm's, for Apple or Google, which sign them straight in
export default function CreateAccountForm({ onBack, onLoggedIn, initialEmail = '' }) {
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [email, setEmail] = useState(initialEmail);
  const [password, setPassword] = useState('');
  const [born, setBorn] = useState({ day: '', month: '', year: '' });
  const [marketing, setMarketing] = useState(false); // never ticked for them: a yes has to be theirs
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
        if (result.challenge) onBack('', t('createAccountForm.youAlreadyHaveAnAccount'));
        else await onLoggedIn({ ...result, remember });
      } catch (err) {
        if (err.status === 403) onBack('', t('createAccountForm.yourAccountIsDeactivatedLog'));
        else if (err.status === 409) onBack('', t('createAccountForm.youAlreadyHaveAnAccount2'));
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
        marketing,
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
            {t('createAccountForm.checkYourEmail')}
          </h1>
          <span className="inbox-icon">
            <Mail size={30} />
          </span>
          <p>{rich('createAccountForm.weSentALinkTo', [<strong />], { email })}</p>
          <p className="hint">{t('createAccountForm.openItToFinishMaking')}</p>
          <button
            className="login-btn"
            type="button"
            onClick={() => onBack(email, t('createAccountForm.openTheLinkWeEmailed'))}
          >
            {t('createAccountForm.goToLogIn')}
          </button>
          <button className="link-btn" type="button" onClick={() => setSent(false)}>
            {t('createAccountForm.wrongAddressChangeIt')}
          </button>
          <div className="inbox-help">
            <h2>{t('createAccountForm.nothingAfterAFewMinutes')}</h2>
            <p className="hint">{t('createAccountForm.lookInYourSpamFolder')}</p>
          </div>
        </div>
      </main>
    );
  }

  return (
    <main className="login-page">
      <form className="login-card" onSubmit={handleSubmit}>
        <PlateDots />
        <h1>{t('createAccountForm.createAccount')}</h1>
        {down && <ServerDown onCheck={checkServer} />}

        {socialProviders.length > 0 && (
          <div className="social-login first">
            <SocialButtons onPick={handleSocial} disabled={loading || down} />
            <p className="or">{t('createAccountForm.orUseYourEmail')}</p>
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
          label={t('createAccountForm.password')}
          name="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />

        <label className="check">
          <input
            type="checkbox"
            checked={marketing}
            onChange={(e) => setMarketing(e.target.checked)}
          />
          {t('createAccountForm.emailMeNewFeatures')}
        </label>

        <ErrorMsg>{message}</ErrorMsg>

        <button className="login-btn" type="submit" disabled={loading || down}>
          {loading ? t('createAccountForm.creatingAccount') : t('createAccountForm.createAccount')}
        </button>
        <p className="hint legal-line">
          {rich('createAccountForm.byCreatingAnAccountYou', [
            <PolicyLink page="terms" />,
            <PolicyLink page="privacy" />,
          ])}
        </p>

        <LoginFoot onBack={onBack} loading={loading} captcha={captcha} message={message} />
      </form>
    </main>
  );
}
