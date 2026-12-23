import ErrorMsg from './ErrorMsg';

// A card that couldn't load, and the button to have another go. what: "your records"
export default function LoadFailed({ what, onRetry }) {
  return (
    <>
      <ErrorMsg>Couldn&apos;t load {what}. Check your signal and try again.</ErrorMsg>
      <div className="card-actions">
        <button className="outline-btn" type="button" onClick={onRetry}>
          Try again
        </button>
      </div>
    </>
  );
}
