import { useState } from 'react';
import { putName } from './api';
import ErrorMsg from './ErrorMsg';
import Field from './Field';
import useSubmit from './useSubmit';

// The Account screen's Name row opens it, and its Cancel closes it
export default function ChangeNameForm({ token, profile, onChanged }) {
  const [firstName, setFirstName] = useState(profile.firstName ?? '');
  const [lastName, setLastName] = useState(profile.lastName ?? '');
  const { loading, message, run } = useSubmit();

  function handleSubmit(event) {
    event.preventDefault();
    run(async () => {
      await putName(token, firstName, lastName);
      // Trimmed, as the API saved them
      onChanged(firstName.trim(), lastName.trim());
    });
  }

  return (
    <form onSubmit={handleSubmit}>
      <div className="form-grid">
        <Field
          id="edit-first-name"
          label="First name"
          error={firstName.trim() ? '' : 'Enter your first name.'}
          autoComplete="given-name"
          value={firstName}
          maxLength={100}
          onChange={(e) => setFirstName(e.target.value)}
          required
        />
        <Field
          id="edit-last-name"
          label="Last name"
          error={lastName.trim() ? '' : 'Enter your last name.'}
          autoComplete="family-name"
          value={lastName}
          maxLength={100}
          onChange={(e) => setLastName(e.target.value)}
          required
        />
      </div>
      <ErrorMsg>{message}</ErrorMsg>
      <div className="panel-actions">
        <button className="pill-btn filled" type="submit" disabled={loading}>
          {loading ? 'Saving…' : 'Save'}
        </button>
      </div>
    </form>
  );
}
