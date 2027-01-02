import { lazy, Suspense } from 'react';
import NotFound from './NotFound';
import { PrivacyPolicy, Terms } from './policies';
import { SAVED_PROFILE } from './session';
import Skeleton from './Skeleton';
import ThemeButton from './ThemeButton';
import { t } from './text';

const Unsubscribe = lazy(() => import('./Unsubscribe'));
const Tools = lazy(() => import('./Tools'));

// The addresses the app stores, Stripe and marketing emails link to, and the free tools: readable with
// no account, so they come before signing in. Any other address but '/' (where the app, emails and
// Stripe all lead) is a mistyped or old link
export default function PublicPage({ path }) {
  const [title, page] = {
    '/privacy': [t('app.privacyPolicy'), <PrivacyPolicy key="privacy" />],
    '/terms': [t('app.terms'), <Terms key="terms" />],
    '/unsubscribe': [t('unsubscribe.unsubscribe'), <Unsubscribe key="unsubscribe" />],
    '/tools': [
      t('app.freeGymCalculators'),
      <Tools key="tools" member={!!localStorage.getItem(SAVED_PROFILE)} />,
    ],
  }[path] ?? [t('app.pageNotFound'), <NotFound key="404" />];
  return (
    <div className="admin-page">
      <main className="admin-content">
        {/* A link, not App's go(): a full page load, as the visitor may have arrived from outside the app */}
        <a className="ghost-btn back-btn" href="/">
          {t('app.backToRepnetic')}
        </a>
        <div className="page-head">
          <h1 className="page-title">{title}</h1>
        </div>
        <Suspense fallback={<Skeleton cards={1} />}>{page}</Suspense>
      </main>
      <ThemeButton />
    </div>
  );
}
