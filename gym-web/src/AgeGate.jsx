import { useState } from 'react';
import { putBirthDate } from './api';
import { PlateDots } from './Brand';
import birthDateCheck from './birthDate';
import BirthDateField from './BirthDateField';
import ErrorMsg from './ErrorMsg';
import useSubmit from './useSubmit';
import { t } from './text';

// Before the app opens, once, for a member who never gave their date of birth: Apple and Google
// don't share it, and signing up didn't always ask. The API checks the age again
export default function AgeGate({ token, name, onSaved, onLogOut }) {
  const [born, setBorn] = useState({ day: '', month: '', year: '' });
  const { loading, message, run } = useSubmit();

  function handleSubmit(event) {
    event.preventDefault();
    run(async () => {
      await putBirthDate(token, birthDateCheck(born).date);
      onSaved();
    });
  }

  return (
    <main className="login-page">
      <form className="login-card" onSubmit={handleSubmit}>
        <PlateDots />
        <h1>{t('ageGate.oneMoreThing')}</h1>
        <p className="age-lead">
          {name ? t('ageGate.hiWhenWereYouBorn', { name }) : t('ageGate.whenWereYouBorn')}
        </p>
        <BirthDateField value={born} onChange={setBorn} />
        <ErrorMsg>{message}</ErrorMsg>
        <button className="login-btn" type="submit" disabled={loading}>
          {loading ? t('ageGate.saving') : t('ageGate.continue')}
        </button>
        <button className="link-btn" type="button" onClick={onLogOut}>
          {t('ageGate.logOut')}
        </button>
      </form>
    </main>
  );
}
