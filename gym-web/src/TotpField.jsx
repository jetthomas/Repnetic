import { useState } from 'react';
import CodeInput from './CodeInput';

// The 2FA code box, with a switch to type a recovery code (K7MQX-3RHPA) instead. The API takes either
// wherever it asks for a code, so a member who lost their phone can log in, reset and turn 2FA off.
// onChange gets the text, not the event
export default function TotpField({ id, value, onChange, autoFocus }) {
  const [recovery, setRecovery] = useState(false);
  return (
    <div className="field">
      <label htmlFor={id}>
        {recovery ? 'Recovery code' : '6-digit code from your authenticator app'}
      </label>
      {recovery ? (
        <input
          id={id}
          className="code-input"
          autoComplete="off"
          spellCheck={false}
          minLength={11}
          maxLength={11}
          value={value}
          onChange={(e) => onChange(e.target.value.toUpperCase().replace(/[^A-Z0-9-]/g, ''))}
          required
          autoFocus={autoFocus}
        />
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
        {recovery ? 'Use a code from your app' : 'Use a recovery code'}
      </button>
    </div>
  );
}
