import { Capacitor } from '@capacitor/core';
import { SocialLogin } from '@capgo/capacitor-social-login';

// Sign in with Apple or Google, through their own sign-in sheets: native in the phone apps, a popup
// on the website. A button shows once its ids are in the build's .env file (README, "Sign in with
// Apple and Google"). Importing this when the app starts also lets the plugin finish a Google popup,
// which loads the site inside the popup window
const env = import.meta.env ?? {};
const platform = Capacitor.getPlatform(); // 'ios', 'android' or 'web'
const googleId = platform === 'ios' ? env.VITE_GOOGLE_IOS_CLIENT_ID : env.VITE_GOOGLE_WEB_CLIENT_ID;

// The buttons to show, Apple's first. The Services ID switches Apple on for the iPhone app too.
// shortcut: no Apple on Android, which would need a sign-in page on the API; add one if Android
// members ask for it (until then they use Google, or a password from Forgot password)
export const socialProviders = [
  ...(env.VITE_APPLE_WEB_ID && platform !== 'android' ? ['apple'] : []),
  ...(googleId ? ['google'] : []),
];

export const providerName = (provider) => (provider === 'apple' ? 'Apple' : 'Google');

let ready = null;
function init() {
  ready ??= SocialLogin.initialize({
    ...(socialProviders.includes('google') && {
      google: {
        webClientId: env.VITE_GOOGLE_WEB_CLIENT_ID,
        iOSClientId: env.VITE_GOOGLE_IOS_CLIENT_ID,
        // The website's popup returns to the site's address as typed in Google Console: no trailing slash
        redirectUrl: window.location.origin,
      },
    }),
    ...(socialProviders.includes('apple') && {
      apple: {
        clientId: env.VITE_APPLE_WEB_ID,
        // '' keeps the iPhone app from posting to a server of the plugin's; the website's popup
        // returns to the site's own address, which the API also uses to swap Apple's code
        redirectUrl: platform === 'ios' ? '' : window.location.origin,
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

// Shows the provider's sign-in sheet. Returns the body for POST /auth/social, or null when the
// person closed the sheet
export async function signInWith(provider) {
  let result;
  try {
    await init();
    ({ result } = await SocialLogin.login({ provider, options: {} }));
  } catch (err) {
    if (err?.code === 'USER_CANCELLED') return null;
    throw new Error(`${providerName(provider)} sign-in didn't work. Try again.`, { cause: err });
  }
  return {
    provider,
    idToken: result.idToken,
    // Apple only: the one-time code, and the name, which Apple gives on the first sign-in only
    code: result.authorizationCode,
    firstName: result.profile?.givenName ?? undefined,
    lastName: result.profile?.familyName ?? undefined,
  };
}
