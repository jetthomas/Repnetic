import usePageTitle from './usePageTitle';
import { DIR, LANGUAGE, LOCALE, t } from './text';

const EMAIL = 'support@repnetic.app';

export const SupportMail = () => <a href={`mailto:${EMAIL}`}>{EMAIL}</a>;

// The privacy policy's and the terms' page. updated: the YYYY-MM-DD it last changed
export default function LegalPage({ title, updated, children }) {
  usePageTitle(title);
  return (
    <article className="card policy" lang="en" dir="ltr">
      <p lang={LANGUAGE} dir={DIR}>
        {t('legalPage.lastUpdated', {
          date: new Date(updated).toLocaleDateString(LOCALE, {
            day: 'numeric',
            month: 'long',
            year: 'numeric',
            timeZone: 'UTC',
          }),
        })}
        {LANGUAGE !== 'en' && ` ${t('legalPage.onlyInEnglish')}`}
      </p>
      {children}
    </article>
  );
}
