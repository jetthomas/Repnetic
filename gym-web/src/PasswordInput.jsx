import { useState } from 'react';
import { Eye, EyeOff, IconSwap } from './icons';
import FieldError from './FieldError';
import useFieldError from './useFieldError';
import { t } from './text';

// A required password box with a show/hide button and a Caps Lock warning; other props go to the
// <input>. Its error shows as the member types (useFieldError): blank by default, or `error` and
// `wait` from NewPasswordField's rule. `rules(shown)`: what to draw under the box in place of the error
export default function PasswordInput({ error, wait, rules, ...props }) {
  const [show, setShow] = useState(false);
  const [caps, setCaps] = useState(false);
  const capsId = `${props.id}-caps`;
  const errorId = rules ? undefined : `${props.id}-error`;
  const message = error ?? (props.value === '' ? t('passwordInput.enterYourPassword') : '');

  // Keep any aria-describedby passed in (the password hint) and add the Caps Lock one
  const describedBy =
    [props['aria-describedby'], caps && capsId].filter(Boolean).join(' ') || undefined;
  const field = useFieldError({
    error: message,
    wait,
    errorId,
    describedBy,
    onChange: props.onChange,
  });

  // Check Caps Lock state safely across Keyboard and Mouse events
  const checkCaps = (e) => {
    if (typeof e.getModifierState === 'function') {
      setCaps(e.getModifierState('CapsLock'));
    }
  };

  return (
    <>
      <div className="password-wrap">
        <input
          type={show ? 'text' : 'password'}
          required
          {...props}
          {...field.props}
          onKeyDown={(e) => {
            checkCaps(e);
            props.onKeyDown?.(e);
          }}
          onKeyUp={(e) => {
            checkCaps(e);
            props.onKeyUp?.(e);
          }}
          onMouseDown={(e) => {
            checkCaps(e);
            props.onMouseDown?.(e);
          }}
          onBlur={(e) => {
            setCaps(false);
            field.props.onBlur();
            props.onBlur?.(e);
          }}
        />
        <button
          type="button"
          className="eye-btn"
          onClick={() => setShow(!show)}
          aria-label={show ? t('passwordInput.hidePassword') : t('passwordInput.showPassword')}
        >
          <IconSwap on={show} onIcon={<EyeOff />} offIcon={<Eye />} />
        </button>
      </div>
      {caps && (
        <p className="caps-lock" id={capsId} role="status">
          {t('passwordInput.capsLockIsOn')}
        </p>
      )}
      {rules ? (
        rules(field.shown)
      ) : (
        <FieldError id={errorId} shown={field.shown}>
          {message}
        </FieldError>
      )}
    </>
  );
}
