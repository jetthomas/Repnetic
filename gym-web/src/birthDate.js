import { t } from './text.js';

const TOO_YOUNG = t('birthDate.youNeedToBe16');

// The three boxes as YYYY-MM-DD, and what's wrong with them ('' = nothing). Repnetic is for people
// aged 16 and over (the privacy policy's Age section); the API checks it again. The free calculator
// has no account behind it, so it asks for any `age`
export default function birthDateCheck({ day, month, year }, age = 16) {
  if (!day || !month || !year) return { error: t('birthDate.enterYourDateOfBirth') };
  const d = new Date(Date.UTC(+year, month - 1, +day));
  const now = new Date();
  const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  const real =
    year.length === 4 &&
    +year >= 1900 &&
    d.getUTCMonth() === month - 1 &&
    d.getUTCDate() === +day &&
    d <= today;
  if (!real) return { error: t('birthDate.enterARealDateLike') };
  if (Date.UTC(+year + age, month - 1, +day) > today) {
    return { error: TOO_YOUNG, wait: false };
  }
  return { date: d.toISOString().slice(0, 10), error: '' };
}
