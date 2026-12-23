import usePageTitle from './usePageTitle';

const EMAIL = 'support@repnetic.app';

export const SupportMail = () => <a href={`mailto:${EMAIL}`}>{EMAIL}</a>;

// The privacy policy's and the terms' page. updated: the YYYY-MM-DD it last changed
export default function LegalPage({ title, updated, children }) {
  usePageTitle(title);
  return (
    <article className="card policy">
      <p>
        Last updated{' '}
        {new Date(updated).toLocaleDateString('en-AU', {
          day: 'numeric',
          month: 'long',
          year: 'numeric',
          timeZone: 'UTC',
        })}
      </p>
      {children}
    </article>
  );
}
