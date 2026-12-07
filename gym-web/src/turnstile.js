// Cloudflare Turnstile, the captcha. No site key (development, tests): no captcha, and the API
// doesn't ask for one
export const siteKey = import.meta.env.VITE_TURNSTILE_SITE_KEY;
export const captchaOn = Boolean(siteKey);

// Cloudflare's script, loaded once, the first time a form with the captcha opens
let script;
export const loadTurnstile = () =>
  (script ??= new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
    s.onload = () => resolve(window.turnstile);
    s.onerror = reject;
    document.head.append(s);
  }));
