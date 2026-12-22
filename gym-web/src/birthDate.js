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
    return { error: 'You need to be 16 or over to use Repnetic.', wait: false };
  }
  return { date: d.toISOString().slice(0, 10), error: '' };
}
