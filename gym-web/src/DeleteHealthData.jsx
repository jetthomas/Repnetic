import { useState } from 'react';
import { deleteHealth } from './api';
import ConfirmDialog from './ConfirmDialog';
import ErrorMsg from './ErrorMsg';
import useSubmit from './useSubmit';
import { t } from './text';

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
        {t('deleteHealthData.deleteMyHealthData')}
      </button>
      {asking && (
        <ConfirmDialog
          title={t('deleteHealthData.deleteYourHealthData')}
          body={t('deleteHealthData.yourAnswersYourWeightLog')}
          confirmLabel={t('deleteHealthData.delete')}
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
