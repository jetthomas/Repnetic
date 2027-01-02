import { StrictMode } from 'react';
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import './index.css';
import './theme.js';
import { reportError } from './api.js';
import App from './App.jsx';
import CrashScreen from './CrashScreen.jsx';
import { DIR, LANGUAGE } from './text.js';

document.documentElement.lang = LANGUAGE;
document.documentElement.dir = DIR;

// Production only: in development the worker would keep serving old files while you edit
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  navigator.serviceWorker.register('/sw.js');
}

// Errors nothing else caught, for the API's log. CrashScreen reports the ones that blank a screen
window.addEventListener('error', (e) => reportError('error', e.error ?? e.message));
window.addEventListener('unhandledrejection', (e) => reportError('rejection', e.reason));

// Back can bring a page out of the browser's cache as it was, still signed in, though the member
// has logged out since in a later page: load it afresh, which asks the server who is signed in
window.addEventListener('pageshow', (e) => e.persisted && window.location.reload());

// Drawn before this script ends, not a moment after: the browser waits for the script before it shows the
// page (vite.config.js), so the fade from the last one never starts on a blank page
flushSync(() =>
  createRoot(document.getElementById('root')).render(
    <StrictMode>
      <CrashScreen>
        <App />
      </CrashScreen>
    </StrictMode>,
  ),
);
