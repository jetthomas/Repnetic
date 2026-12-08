// A box's error under it, while useFieldError shows it. `id` is the errorId the box points at
export default function FieldError({ id, shown, children }) {
  if (!shown) return null;
  return (
    <p id={id} className="field-error">
      {children}
    </p>
  );
}
