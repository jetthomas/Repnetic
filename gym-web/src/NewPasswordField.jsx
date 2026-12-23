import PasswordInput from './PasswordInput';

// The password rule in one place, as the member types: 10 to 128 characters with a symbol. The
// API checks it again, and also refuses easily guessed ones, which only it can tell
function passwordCheck(password) {
  const length = [...password].length; // as the API counts: an emoji is one
  if (password === '') return { error: 'Enter a password.' };
  if (length > 128) return { error: 'Use 128 characters or fewer.', wait: false };
  if (length < 10) return { error: 'Use at least 10 characters.' };
  if (/^[A-Za-z0-9]*$/.test(password)) return { error: 'Add a symbol like ! @ # $.' };
  return { error: '' };
}

export default function NewPasswordField({ id, label, ...props }) {
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <PasswordInput
        id={id}
        aria-describedby={`${id}-hint`}
        autoComplete="new-password"
        {...passwordCheck(props.value ?? '')}
        {...props}
      />
      <p className="hint" id={`${id}-hint`}>
        At least 10 characters, including a symbol like !&nbsp;@&nbsp;#&nbsp;$
      </p>
    </div>
  );
}
