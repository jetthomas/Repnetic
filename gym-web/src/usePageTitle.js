import { useEffect } from 'react';

// The tab's name while a public page is open, for a visitor with several tabs or a search result
export default function usePageTitle(title) {
  useEffect(() => {
    document.title = `${title} | Repnetic`;
    return () => {
      document.title = 'Repnetic';
    };
  }, [title]);
}
