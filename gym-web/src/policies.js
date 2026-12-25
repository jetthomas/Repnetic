import { lazy } from 'react';

// The two long policies, downloaded when one is opened: on its own page, or in a pop-up (PolicyLink.jsx)
export const PrivacyPolicy = lazy(() => import('./PrivacyPolicy'));
export const Terms = lazy(() => import('./Terms'));
