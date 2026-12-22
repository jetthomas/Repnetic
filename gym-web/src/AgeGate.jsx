import { useState } from 'react';
import { putBirthDate } from './api';
import birthDateCheck from './birthDate';
import BirthDateField from './BirthDateField';
import ErrorMsg from './ErrorMsg';
import useSubmit from './useSubmit';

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
        <div className="plate-dots" aria-hidden="true">
          <i />
          <i />
          <i />
          <i />
        </div>
        <h1>One more thing</h1>
        <p className="age-lead">{name ? `Hi ${name}. ` : ''}When were you born?</p>
        <BirthDateField value={born} onChange={setBorn} />
        <ErrorMsg>{message}</ErrorMsg>
        <button className="login-btn" type="submit" disabled={loading}>
          {loading ? 'Saving…' : 'Continue'}
        </button>
        <button className="link-btn" type="button" onClick={onLogOut}>
          Log out
        </button>
      </form>
    </main>
  );
}
