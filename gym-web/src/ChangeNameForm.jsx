import { useState } from 'react';
import { putName } from './api';
import ErrorMsg from './ErrorMsg';
import NameFields from './NameFields';
import useSubmit from './useSubmit';
import { t } from './text';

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
        <NameFields first={firstName} last={lastName} onFirst={setFirstName} onLast={setLastName} />
      </div>
      <ErrorMsg>{message}</ErrorMsg>
      <div className="panel-actions">
        <button className="pill-btn filled" type="submit" disabled={loading}>
          {loading ? t('changeNameForm.saving') : t('changeNameForm.save')}
        </button>
      </div>
    </form>
  );
}
