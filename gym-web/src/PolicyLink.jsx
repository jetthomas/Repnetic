import { Suspense, useState } from 'react';
import { createPortal } from 'react-dom';
import { PrivacyPolicy, Terms } from './policies';
import Skeleton from './Skeleton';
import useModal, { closeOnBackdrop } from './useModal';
import { t } from './text';

const PAGES = {
  terms: [t('policyLink.terms'), Terms],
  privacy: [t('policyLink.privacyPolicy'), PrivacyPolicy],
};

// A link to /terms or /privacy that opens the page in a pop-up instead, so a half-filled form
// under it keeps what's typed. Its address still opens in a new tab
export default function PolicyLink({ page, children }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <a
        href={`/${page}`}
        onClick={(e) => {
          if (e.metaKey || e.ctrlKey || e.shiftKey) return;
          e.preventDefault();
          setOpen(true);
        }}
      >
        {children}
      </a>
      {/* In <body>: a pop-up and its headings can't sit inside the sentence's <p> */}
      {open &&
        createPortal(<PolicySheet page={page} onClose={() => setOpen(false)} />, document.body)}
    </>
  );
}

function PolicySheet({ page, onClose }) {
  const ref = useModal();
  // The Terms link to the privacy policy (and back) changes the page here, not the browser's
  const [shown, setShown] = useState(page);
  const [title, Page] = PAGES[shown];
  return (
    <dialog
      ref={ref}
      className="sheet picker policy-sheet"
      aria-labelledby="policy-title"
      // Tapping outside closes it
      closedby="any"
      onCancel={onClose}
      onClick={(e) => {
        const other = e.target.closest?.('a[href="/terms"], a[href="/privacy"]');
        if (other) {
          e.preventDefault();
          setShown(other.getAttribute('href').slice(1));
          ref.current.scrollTop = 0;
        } else closeOnBackdrop(onClose)(e);
      }}
    >
      <div className="section-head split-head">
        <h2 id="policy-title">{title}</h2>
        <button className="pill-btn" type="button" onClick={onClose}>
          {t('policyLink.close')}
        </button>
      </div>
      <Suspense fallback={<Skeleton lines={6} />}>
        <Page />
      </Suspense>
    </dialog>
  );
}
