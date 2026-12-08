import useFieldError from './useFieldError';
import FieldError from './FieldError';

// A labelled text box with its error under it, shown as the member types (useFieldError). `error`
// and `wait` come from a check such as rangeCheck; the other props go to the <input>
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
      <label htmlFor={id}>{label}</label>
      <input id={id} {...input} {...props} />
      <FieldError id={errorId} shown={shown}>
        {error}
      </FieldError>
      {children}
    </div>
  );
}
