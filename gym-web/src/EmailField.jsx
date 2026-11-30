import Field from './Field';

// As the API's valid_email: something, one @, then a dot that doesn't start or end what follows
const looksLikeEmail = (email) => /^[^@\s]+@[^@\s.][^@\s]*\.[^@\s]*[^@\s.]$/.test(email);

// The email box every form shares; extra props (value, onChange, maxLength…) go to the <input>
export default function EmailField(props) {
  const email = props.value ?? '';
  return (
    <Field
      id="email"
      label="Email address"
      error={
        email === ''
          ? 'Enter your email address.'
          : looksLikeEmail(email)
            ? ''
            : 'Enter an email address like name@example.com.'
      }
      name="email"
      type="email"
      placeholder="name@example.com"
      // "username", not "email": password managers save and fill the password against it
      autoComplete="username"
      spellCheck={false}
      required
      {...props}
    />
  );
}
