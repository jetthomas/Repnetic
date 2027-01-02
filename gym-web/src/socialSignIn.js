import { SocialLogin } from '@capgo/capacitor-social-login';
import { t } from './text.js';

// Sign in with Apple or Google, in their own popup. A button shows once its ids are in the build's .env file (README, "Sign in with
// Apple and Google"). Importing this when the app starts also lets the plugin finish a Google popup,
// which loads the site inside the popup window
const env = import.meta.env ?? {};

// The buttons to show, Apple's first
export const socialProviders = [
  ...(env.VITE_APPLE_WEB_ID ? ['apple'] : []),
  ...(env.VITE_GOOGLE_WEB_CLIENT_ID ? ['google'] : []),
];

export const providerName = (provider) => (provider === 'apple' ? 'Apple' : 'Google');

// Where the plugin keeps a Google sign-in's tokens on the website (its google-provider.js)
export const GOOGLE_KEPT = 'capgo_social_login_google_state';

let ready = null;
function init() {
  ready ??= SocialLogin.initialize({
    ...(socialProviders.includes('google') && {
      google: {
        webClientId: env.VITE_GOOGLE_WEB_CLIENT_ID,
        // The popup returns to the site's address as typed in Google Console: no trailing slash
        redirectUrl: window.location.origin,
      },
    }),
    ...(socialProviders.includes('apple') && {
      apple: {
        clientId: env.VITE_APPLE_WEB_ID,
        // The popup returns to the site's own address, which the API also uses to swap Apple's code
        redirectUrl: window.location.origin,
        // Hands Apple's one-time code to us untouched, for the API to swap
        useProperTokenExchange: true,
      },
    }),
  }).catch((err) => {
    ready = null; // let the next tap try again
    throw err;
  });
  return ready;
}
if (socialProviders.length) init();

// Opens the provider's sign-in popup. Returns the body for POST /auth/social, or null when the
// person closed it
export async function signInWith(provider) {
  let result;
  try {
    await init();
    // A nonce of its own, so a token made for one sign-in can't be used again for another
    const options = provider === 'google' ? { nonce: crypto.randomUUID() } : {};
    ({ result } = await SocialLogin.login({ provider, options }));
  } catch (err) {
    if (err?.code === 'USER_CANCELLED') return null;
    throw new Error(t('socialSignIn.signInDidntWorkTry', { provider: providerName(provider) }), {
      cause: err,
    });
  }
  // On the website the plugin keeps Google's tokens in localStorage, where they'd outlive logging
  // out: the next person on a shared computer could sign in with them. We only need them once.
  // Not SocialLogin.logout(): it clears them only after a call to Google that our CSP blocks
  localStorage.removeItem(GOOGLE_KEPT);
  return {
    provider,
    idToken: result.idToken,
    // Apple only: the one-time code, and the name, which Apple gives on the first sign-in only
    code: result.authorizationCode,
    firstName: result.profile?.givenName ?? undefined,
    lastName: result.profile?.familyName ?? undefined,
  };
}
