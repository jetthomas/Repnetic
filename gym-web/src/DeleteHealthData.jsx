import { useState } from 'react';
import { deleteHealth } from './api';
import ConfirmDialog from './ConfirmDialog';
import ErrorMsg from './ErrorMsg';
import useSubmit from './useSubmit';

// Deletes everything about the member's body and food, after a yes. On both the calorie target form
// and its set-up, as weigh-ins can be logged with no target
export default function DeleteHealthData({ token, onDeleted }) {
  const [asking, setAsking] = useState(false);
  const { loading, message, run } = useSubmit();
  return (
    <div className="form-danger">
      <ErrorMsg>{message}</ErrorMsg>
      <button
        className="outline-btn danger"
        type="button"
        onClick={() => setAsking(true)}
        disabled={loading}
      >
        Delete my health data
      </button>
      {asking && (
        <ConfirmDialog
          title="Delete your health data?"
          body="Your answers, your weight log, your measurements, your water log, your saved meals and every food entry are deleted for good."
          confirmLabel="Delete"
          danger
          onConfirm={() => {
            setAsking(false);
            run(async () => {
              await deleteHealth(token);
              onDeleted();
            });
          }}
          onCancel={() => setAsking(false)}
        />
      )}
    </div>
  );
}
