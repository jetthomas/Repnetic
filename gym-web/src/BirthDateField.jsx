import birthDateCheck from './birthDate';
import FieldError from './FieldError';
import { digits } from './numberInput';
import useFieldError from './useFieldError';

// Day, month and year in three boxes: `value` is { day, month, year } as typed, and birthDateCheck
// turns it into a date. On sign-up, and once for members who never gave theirs (AgeGate.jsx)
export default function BirthDateField({ value, onChange }) {
  const check = birthDateCheck(value);
  const box = (part) => digits((text) => onChange({ ...value, [part]: text }));
  // On the year box, the last one typed in; shown under all three
  const dob = useFieldError({
    error: check.error,
    wait: check.wait,
    errorId: 'dob-error',
    describedBy: 'dob-hint',
    onChange: box('year'),
  });
  return (
    <fieldset className="field">
      <legend>Date of birth</legend>
      <div className="field-pair dob">
        <input
          aria-label="Day"
          placeholder="DD"
          inputMode="numeric"
          autoComplete="bday-day"
          maxLength={2}
          value={value.day}
          onChange={box('day')}
        />
        <input
          aria-label="Month"
          placeholder="MM"
          inputMode="numeric"
          autoComplete="bday-month"
          maxLength={2}
          value={value.month}
          onChange={box('month')}
        />
        <input
          aria-label="Year"
          placeholder="YYYY"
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
      <p className="hint" id="dob-hint">
        To check you&apos;re 16 or over, and to work out your calorie target.
      </p>
    </fieldset>
  );
}
