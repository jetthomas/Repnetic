import { useState } from 'react';
import CodeInput from './CodeInput';
import FieldError from './FieldError';
import useFieldError from './useFieldError';
import { t } from './text';

// A recovery code box (K7MQX-3RHPA), with its error as the member types (useFieldError)
function RecoveryInput({ id, value, onChange, autoFocus }) {
  const errorId = `${id}-error`;
  const error = value.length < 11 ? t('totpField.enterThe11CharacterRecovery') : '';
  const field = useFieldError({
    error,
    errorId,
    onChange: (e) => onChange(e.target.value.toUpperCase().replace(/[^A-Z0-9-]/g, '')),
  });
  return (
    <>
      <input
        id={id}
        className="code-input"
        autoComplete="off"
        spellCheck={false}
        minLength={11}
        maxLength={11}
        value={value}
        required
        autoFocus={autoFocus}
        {...field.props}
      />
      <FieldError id={errorId} shown={field.shown}>
        {error}
      </FieldError>
    </>
  );
}

// The 2FA code box, with a switch to type a recovery code (K7MQX-3RHPA) instead. The API takes either
// wherever it asks for a code, so a member who lost their phone can log in, reset and turn 2FA off.
// onChange gets the text, not the event
export default function TotpField({ id, value, onChange, autoFocus }) {
  const [recovery, setRecovery] = useState(false);
  return (
    <div className="field">
      <label htmlFor={id}>
        {recovery ? t('totpField.recoveryCode') : t('totpField.n6DigitCodeFromYour')}
      </label>
      {recovery ? (
        <RecoveryInput id={id} value={value} onChange={onChange} autoFocus={autoFocus} />
      ) : (
        <CodeInput id={id} value={value} onChange={onChange} autoFocus={autoFocus} />
      )}
      <button
        className="link-btn"
        type="button"
        onClick={() => {
          setRecovery(!recovery);
          onChange('');
        }}
      >
        {recovery ? t('totpField.useACodeFromYour') : t('totpField.useARecoveryCode')}
      </button>
    </div>
  );
}
