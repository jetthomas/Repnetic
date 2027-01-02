import PasswordInput from './PasswordInput';
import { t } from './text';

// The password they have now, to log in or before a security change. `onChange` gets the text;
// `children` go under the box, and other props to the <input>
export default function PasswordField({
  id,
  label = t('passwordInput.password'),
  onChange,
  children,
  ...props
}) {
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <PasswordInput
        id={id}
        autoComplete="current-password"
        onChange={(e) => onChange(e.target.value)}
        {...props}
      />
      {children}
    </div>
  );
}
