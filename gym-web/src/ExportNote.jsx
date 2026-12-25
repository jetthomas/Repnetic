import { dropExport, saveExport, startExport, useExport } from './exportJob';
import useSubmit from './useSubmit';
import { t } from './text';

// Floats over any page once an export started on Account is done, for a member who has left it.
// onAccount: Account shows a failure itself
export default function ExportNote({ token, onAccount }) {
  const job = useExport();
  const saving = useSubmit();
  const ready = job?.state === 'ready';
  if (!ready && !(job?.state === 'failed' && !onAccount)) return null;
  return (
    <div className="float-note" role="status">
      <span className="float-note-text">
        <strong>
          {ready ? t('exportNote.yourExportIsReady') : t('exportNote.yourExportStopped')}
        </strong>
        <span>{ready ? saving.message || t('exportNote.asASpreadsheet') : job.message}</span>
      </span>
      <button className="rest-btn" type="button" onClick={dropExport}>
        {t('exportNote.close')}
      </button>
      <button
        className="rest-btn skip"
        type="button"
        onClick={() => (ready ? saving.run(saveExport) : startExport(token))}
      >
        {ready ? t('exportNote.save') : t('exportNote.tryAgain')}
      </button>
    </div>
  );
}
