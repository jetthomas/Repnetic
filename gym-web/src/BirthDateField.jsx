import birthDateCheck from './birthDate';
import FieldError from './FieldError';
import FieldMark from './FieldMark';
import { digits } from './numberInput';
import useFieldError from './useFieldError';
import { t } from './text';

// Day, month and year in three boxes: `value` is { day, month, year } as typed, and birthDateCheck
// turns it into a date. On sign-up, once for members who never gave theirs (AgeGate.jsx), and in the
// calorie forms (BirthField). `hint`: the line under them, null for none
export default function BirthDateField({
  value,
  onChange,
  check = birthDateCheck(value),
  hint = t('birthDateField.toCheckYoure16Or'),
}) {
  const box = (part) => digits((text) => onChange({ ...value, [part]: text }));
  // On the year box, the last one typed in; shown under all three
  const dob = useFieldError({
    error: check.error,
    wait: check.wait,
    errorId: 'dob-error',
    describedBy: hint && 'dob-hint',
    onChange: box('year'),
  });
  return (
    <fieldset className="field">
      <legend>
        {t('birthDateField.dateOfBirth')}
        <FieldMark
          error={check.error}
          shown={dob.shown}
          blank={!value.day && !value.month && !value.year}
        />
      </legend>
      <div className="field-pair dob">
        <input
          aria-label={t('birthDateField.day')}
          placeholder={t('birthDateField.dd')}
          inputMode="numeric"
          autoComplete="bday-day"
          maxLength={2}
          value={value.day}
          onChange={box('day')}
        />
        <input
          aria-label={t('birthDateField.month')}
          placeholder={t('birthDateField.mm')}
          inputMode="numeric"
          autoComplete="bday-month"
          maxLength={2}
          value={value.month}
          onChange={box('month')}
        />
        <input
          aria-label={t('birthDateField.year')}
          placeholder={t('birthDateField.yyyy')}
          inputMode="numeric"
          autoComplete="bday-year"
          maxLength={4}
          value={value.year}
          {...dob.props}
        />
      </div>
      <FieldError id="dob-error" shown={dob.shown}>
        {check.error}
      </FieldError>
      {hint && (
        <p className="hint" id="dob-hint">
          {hint}
        </p>
      )}
    </fieldset>
  );
}
