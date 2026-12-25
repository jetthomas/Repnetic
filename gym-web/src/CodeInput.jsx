import useFieldError from './useFieldError';
import FieldError from './FieldError';
import { t } from './text';

// A 6-digit authenticator code box; onChange gets the digits, not the event. Its error shows as the
// member types (useFieldError)
export default function CodeInput({ onChange, ...props }) {
  const errorId = `${props.id}-error`;
  const error = (props.value ?? '').length < 6 ? t('codeInput.enterThe6DigitCode') : '';
  const field = useFieldError({
    error,
    errorId,
    onChange: (e) => onChange(e.target.value.replace(/\D/g, '')),
  });
  return (
    <>
      <input
        className="code-input"
        inputMode="numeric"
        autoComplete="one-time-code"
        minLength={6}
        maxLength={6}
        required
        {...props}
        {...field.props}
      />
      <FieldError id={errorId} shown={field.shown}>
        {error}
      </FieldError>
    </>
  );
}
