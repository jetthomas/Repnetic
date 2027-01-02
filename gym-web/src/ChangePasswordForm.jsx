import { useState } from 'react';
import { changePassword } from './api';
import ErrorMsg from './ErrorMsg';
import NewPasswordField from './NewPasswordField';
import PasswordField from './PasswordField';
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
      <PasswordField
        id="current-password"
        label={t('changePasswordForm.currentPassword')}
        value={current}
        onChange={setCurrent}
      />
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
