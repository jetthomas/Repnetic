import { useState } from 'react';
import { changeEmail } from './api';
import EmailField from './EmailField';
import ErrorMsg from './ErrorMsg';
import PasswordInput from './PasswordInput';
import { providerName, signInWith } from './socialSignIn';
import useSubmit from './useSubmit';

// The Account screen's Email row opens it. It only mails a link to the new address: the email
// changes when that's opened. Confirmed like deleting: the password, or Apple or Google for a member
// who has none (confirmWith)
export default function ChangeEmailForm({ token, hasPassword, confirmWith, onSent }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const { loading, message, run } = useSubmit();

  function handleSubmit(event) {
    event.preventDefault();
    run(async () => {
      let confirmation = { password };
      if (!hasPassword) {
        const proof = await signInWith(confirmWith);
        if (!proof) return; // they closed the sheet
        confirmation = { provider: proof.provider, idToken: proof.idToken };
      }
      await changeEmail(token, email, confirmation);
      onSent(email.trim());
    });
  }

  return (
    <form onSubmit={handleSubmit}>
      <div className="form-grid">
        <EmailField
          id="new-email"
          className={hasPassword ? 'field' : 'field span-2'}
          label="New email address"
          autoComplete="email"
          value={email}
          maxLength={256}
          onChange={(e) => setEmail(e.target.value)}
        />
        {hasPassword && (
          <div className="field">
            <label htmlFor="email-password">Password</label>
            <PasswordInput
              id="email-password"
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </div>
        )}
      </div>
      <ErrorMsg>{message}</ErrorMsg>
      <div className="panel-actions">
        <p className="hint">
          We’ll email a link to it. Nothing changes until you open it.
          {!hasPassword && ` ${providerName(confirmWith)} asks you to confirm it’s you.`}
        </p>
        <button className="pill-btn filled" type="submit" disabled={loading}>
          {loading ? 'Sending…' : 'Send link'}
        </button>
      </div>
    </form>
  );
}
