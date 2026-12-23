import { dropExport, saveExport, startExport, useExport } from './exportJob';
import useSubmit from './useSubmit';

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
        <strong>{ready ? 'Your export is ready' : 'Your export stopped'}</strong>
        <span>{ready ? saving.message || 'As a spreadsheet' : job.message}</span>
      </span>
      <button className="rest-btn" type="button" onClick={dropExport}>
        Close
      </button>
      <button
        className="rest-btn skip"
        type="button"
        onClick={() => (ready ? saving.run(saveExport) : startExport(token))}
      >
        {ready ? 'Save' : 'Try again'}
      </button>
    </div>
  );
}
