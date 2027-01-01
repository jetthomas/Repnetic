import FieldError from './FieldError';
import FieldMark from './FieldMark';
import PasswordInput from './PasswordInput';
import { t } from './text';

// As the API counts: an emoji is one
const lengthOf = (password) => [...password].length;
const hasSymbol = (password) => /[^A-Za-z0-9]/.test(password);

// The password rule in one place, as the member types: 10 to 128 characters with a symbol. The
// API checks it again, and also refuses easily guessed ones, which only it can tell
function passwordCheck(password) {
  const length = lengthOf(password);
  if (password === '') return { error: t('newPasswordField.enterAPassword') };
  if (length > 128) return { error: t('newPasswordField.use128CharactersOrFewer'), wait: false };
  if (length < 10) return { error: t('newPasswordField.useAtLeast10Characters') };
  if (!hasSymbol(password)) return { error: t('newPasswordField.addASymbolLike') };
  return { error: '' };
}

// Under the box: each half of the rule with a mark of its own, so the label has none
export default function NewPasswordField({ id, label, ...props }) {
  const password = props.value ?? '';
  const check = passwordCheck(password);
  const length = lengthOf(password);
  const rule = (met, shown, children) => (
    <li data-state={met ? 'ok' : shown ? 'bad' : undefined}>
      <FieldMark error={!met} shown={shown} />
      {children}
    </li>
  );
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <PasswordInput
        id={id}
        aria-describedby={`${id}-rules`}
        autoComplete="new-password"
        {...check}
        rules={(shown) => (
          <div id={`${id}-rules`}>
            <ul className="password-rules">
              {rule(
                length >= 10,
                shown,
                <>
                  {t('newPasswordField.n10CharactersOrMore')}
                  {length < 10 && (
                    <span className="rule-count">
                      {t('newPasswordField.countOf10', { count: length })}
                    </span>
                  )}
                </>,
              )}
              {rule(hasSymbol(password), shown, t('newPasswordField.aSymbolLike'))}
            </ul>
            {/* Too long, which neither line says */}
            <FieldError shown={shown && length > 128}>{check.error}</FieldError>
          </div>
        )}
        {...props}
      />
    </div>
  );
}
