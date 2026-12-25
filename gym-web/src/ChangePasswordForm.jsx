import { useState } from 'react';
import { changePassword } from './api';
import ErrorMsg from './ErrorMsg';
import NewPasswordField from './NewPasswordField';
import PasswordInput from './PasswordInput';
import useSubmit from './useSubmit';
import { t } from './text';

// The Account screen's Password row opens it, and its Cancel closes it
export default function ChangePasswordForm({ token, onChanged }) {
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const { loading, message, run } = useSubmit();

  function handleSubmit(event) {
    event.preventDefault();
    run(async () => {
      // Every other device is signed out; this one gets a new token back
      const result = await changePassword(token, current, next);
      onChanged(result.accessToken);
    });
  }

  return (
    <form onSubmit={handleSubmit}>
      <div className="field">
        <label htmlFor="current-password">{t('changePasswordForm.currentPassword')}</label>
        <PasswordInput
          id="current-password"
          autoComplete="current-password"
          value={current}
          onChange={(e) => setCurrent(e.target.value)}
        />
      </div>
      <NewPasswordField
        id="new-password"
        label={t('changePasswordForm.newPassword')}
        value={next}
        onChange={(e) => setNext(e.target.value)}
      />
      <ErrorMsg>{message}</ErrorMsg>
      <button className="login-btn" type="submit" disabled={loading}>
        {loading ? t('changePasswordForm.saving') : t('changePasswordForm.changePassword')}
      </button>
    </form>
  );
}
