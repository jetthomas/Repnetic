import useFieldError from './useFieldError';
import FieldError from './FieldError';
import FieldMark from './FieldMark';

// A labelled text box with its mark (FieldMark) and, under it, its error, both as the member types
// (useFieldError). `error` and `wait` come from a check such as rangeCheck; the other props go to the
// <input>
export default function Field({ id, label, error, wait, className = 'field', children, ...input }) {
  const errorId = `${id}-error`;
  const { shown, props } = useFieldError({
    error,
    wait,
    errorId,
    describedBy: input['aria-describedby'],
    onChange: input.onChange,
  });
  return (
    <div className={className}>
      <label htmlFor={id}>
        {label}
        <FieldMark error={error} shown={shown} blank={!input.value} />
      </label>
      <input id={id} {...input} {...props} />
      <FieldError id={errorId} shown={shown}>
        {error}
      </FieldError>
      {children}
    </div>
  );
}
