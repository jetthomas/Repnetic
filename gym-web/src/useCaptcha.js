import { useState } from 'react';
import { captchaOn } from './turnstile';
import { t } from './text.js';

export const tickTheBox = t('useCaptcha.tickTheBoxBelowTo');

// The robot check's token, for a form that shows <Captcha key={tries} onToken={setToken} />.
// take() goes in the send: it stops one with no token yet, and returns the token to send
export default function useCaptcha() {
  const [token, setToken] = useState('');
  const [tries, setTries] = useState(0);
  function take() {
    if (captchaOn && !token) {
      // Cloudflare's box shows once it wants a click (Captcha.jsx then scrolls to it)
      if (document.querySelector('.captcha.asking')) throw new Error(tickTheBox);
      throw new Error(t('useCaptcha.checkingYoureNotARobot'));
    }
    // A token works once: whatever the answer, the next try needs a new one
    setTries((n) => n + 1);
    return token;
  }
  return { take, tries, setToken };
}
