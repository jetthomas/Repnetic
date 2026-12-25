import { useEffect } from 'react';

// The tab's name while a page is open, for someone with several tabs, and for the browser's history.
// None: another part of the page names it
export default function usePageTitle(title) {
  useEffect(() => {
    if (!title) return;
    document.title = `${title} | Repnetic`;
    return () => {
      document.title = 'Repnetic';
    };
  }, [title]);
}
