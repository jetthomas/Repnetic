import Field from './Field';

// First and last name, for signing up and changing them. onFirst and onLast get the text
export default function NameFields({ first, last, onFirst, onLast }) {
  return (
    <>
      <Field
        id="firstName"
        label="First name"
        error={first.trim() ? '' : 'Enter your first name.'}
        name="firstName"
        autoComplete="given-name"
        value={first}
        maxLength={100}
        onChange={(e) => onFirst(e.target.value)}
        required
      />
      <Field
        id="lastName"
        label="Last name"
        error={last.trim() ? '' : 'Enter your last name.'}
        name="lastName"
        autoComplete="family-name"
        value={last}
        maxLength={100}
        onChange={(e) => onLast(e.target.value)}
        required
      />
    </>
  );
}
