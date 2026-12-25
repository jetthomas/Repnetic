import { useEffect, useRef, useState } from 'react';
import { acceptPrivacy } from './api';
import ErrorMsg from './ErrorMsg';
import { POLICY_VERSION } from './policyVersion';
import PrivacyPolicy from './PrivacyPolicy';
import { t } from './text';

// Before the app opens: the privacy policy, read to its end and accepted. A new member sees it after
// first signing in (email, Apple or Google), and everyone sees it again when POLICY_VERSION moves on
export default function PrivacyGate({ token, changed, onAccepted, onLogOut }) {
  const end = useRef(null);
  const bar = useRef(null);
  const [readToEnd, setReadToEnd] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  // The policy's end in sight, above the bar stuck over the bottom of the screen: however they got
  // there (a swipe, the keyboard, a screen reader), and at once on a screen tall enough for it all
  useEffect(() => {
    const watch = new IntersectionObserver(([e]) => e.isIntersecting && setReadToEnd(true), {
      rootMargin: `0px 0px -${bar.current.offsetHeight}px 0px`,
    });
    watch.observe(end.current);
    return () => watch.disconnect();
  }, []);

  async function accept() {
    setError('');
    setSaving(true);
    try {
      await acceptPrivacy(token, POLICY_VERSION);
      // The policy was scrolled to its end to accept it: the page that opens next starts at the top
      window.scrollTo(0, 0);
      onAccepted(POLICY_VERSION);
    } catch (err) {
      setError(err.message);
      setSaving(false);
    }
  }

  return (
    <main className="admin-content">
      <div className="page-head">
        <h1 className="page-title">
          {changed
            ? t('privacyGate.ourPrivacyPolicyHasChanged')
            : t('privacyGate.ourPrivacyPolicy')}
        </h1>
      </div>
      <p className="hint privacy-lead">{t('privacyGate.readItToTheEnd')}</p>
      <PrivacyPolicy />
      <div ref={end} className="privacy-end" />
      <div ref={bar} className="privacy-accept">
        <ErrorMsg>{error}</ErrorMsg>
        <button
          className="login-btn"
          type="button"
          disabled={!readToEnd || saving}
          onClick={accept}
        >
          {saving
            ? t('privacyGate.saving')
            : readToEnd
              ? t('privacyGate.iAccept')
              : t('privacyGate.scrollToTheEndTo')}
        </button>
        <button className="link-btn" type="button" onClick={onLogOut}>
          {t('privacyGate.logOut')}
        </button>
      </div>
    </main>
  );
}
