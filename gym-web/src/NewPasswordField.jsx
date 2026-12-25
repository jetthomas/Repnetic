import PasswordInput from './PasswordInput';
import { t } from './text';

// The password rule in one place, as the member types: 10 to 128 characters with a symbol. The
// API checks it again, and also refuses easily guessed ones, which only it can tell
function passwordCheck(password) {
  const length = [...password].length; // as the API counts: an emoji is one
  if (password === '') return { error: t('newPasswordField.enterAPassword') };
  if (length > 128) return { error: t('newPasswordField.use128CharactersOrFewer'), wait: false };
  if (length < 10) return { error: t('newPasswordField.useAtLeast10Characters') };
  if (/^[A-Za-z0-9]*$/.test(password)) return { error: t('newPasswordField.addASymbolLike') };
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
        {t('newPasswordField.atLeast10CharactersIncluding')}
      </p>
    </div>
  );
}
