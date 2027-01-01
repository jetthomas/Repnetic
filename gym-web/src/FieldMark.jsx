const GLYPH = { ok: 'M5 12.5l4.5 4.5L19 7.5', bad: 'M12 4v9M12 19.5v.01' };

// The small mark at the end of a box's label, as the member types: a ring while it still needs
// something, a tick once it's right, a ! while its error shows (useFieldError). A box that's fine left
// blank has none, but keeps its room so the label doesn't move. None on the password or code someone
// logs in with: only the API knows if that's right. Screen readers get the error itself instead
export default function FieldMark({ error, shown, blank }) {
  const state = error ? (shown ? 'bad' : 'todo') : blank ? 'none' : 'ok';
  return (
    <span className="field-mark" data-state={state} aria-hidden="true">
      <svg viewBox="0 0 24 24" width="12" height="12">
        <path d={GLYPH[state]} />
      </svg>
    </span>
  );
}
