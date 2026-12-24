const TOO_YOUNG = 'You need to be 16 or over to use Repnetic.';

// The three boxes as YYYY-MM-DD, and what's wrong with them ('' = nothing). Repnetic is for people
// aged 16 and over (the privacy policy's Age section); the API checks it again
export default function birthDateCheck({ day, month, year }) {
  if (!day || !month || !year) return { error: 'Enter your date of birth.' };
  const d = new Date(Date.UTC(+year, month - 1, +day));
  const now = new Date();
  const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  const real =
    year.length === 4 &&
    +year >= 1900 &&
    d.getUTCMonth() === month - 1 &&
    d.getUTCDate() === +day &&
    d <= today;
  if (!real) return { error: 'Enter a real date, like 17 05 1990.' };
  if (Date.UTC(+year + 16, month - 1, +day) > today) {
    return { error: TOO_YOUNG, wait: false };
  }
  return { date: d.toISOString().slice(0, 10), error: '' };
}

// The same rule for one date box: its props (Field), given what's in it and today, both YYYY-MM-DD
export function bornCheck(value, today) {
  const max = `${today.slice(0, 4) - 16}${today.slice(4)}`;
  return { max, error: value > max ? TOO_YOUNG : '', wait: false };
}
