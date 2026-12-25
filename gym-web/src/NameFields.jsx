import Field from './Field';
import { t } from './text';

// First and last name, for signing up and changing them. onFirst and onLast get the text
export default function NameFields({ first, last, onFirst, onLast }) {
  return (
    <>
      <Field
        id="firstName"
        label={t('nameFields.firstName')}
        error={first.trim() ? '' : t('nameFields.enterYourFirstName')}
        name="firstName"
        autoComplete="given-name"
        value={first}
        maxLength={100}
        onChange={(e) => onFirst(e.target.value)}
        required
      />
      <Field
        id="lastName"
        label={t('nameFields.lastName')}
        error={last.trim() ? '' : t('nameFields.enterYourLastName')}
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
