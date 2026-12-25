import { t } from './text.js';

// Cloudflare Turnstile, the captcha. No site key (development, tests): no captcha, and the API
// doesn't ask for one
export const siteKey = import.meta.env.VITE_TURNSTILE_SITE_KEY;
export const captchaOn = Boolean(siteKey);

// Cloudflare's script, loaded once, the first time a form with the captcha opens. A failed load
// is forgotten, so the next call tries again
let script;
export const loadTurnstile = () =>
  (script ??= new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
    s.onload = () => resolve(window.turnstile);
    s.onerror = () => {
      s.remove();
      script = undefined;
      reject(new Error(t('turnstile.couldntLoadTheRobotCheck')));
    };
    document.head.append(s);
  }));
