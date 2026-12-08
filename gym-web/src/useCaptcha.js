import { useState } from 'react';
import { captchaOn } from './turnstile';

// The robot check's token, for a form that shows <Captcha key={tries} onToken={setToken} />.
// take() goes in the send: it stops one with no token yet, and returns the token to send
export default function useCaptcha() {
  const [token, setToken] = useState('');
  const [tries, setTries] = useState(0);
  function take() {
    if (captchaOn && !token) throw new Error("Checking you're not a robot… try again in a moment.");
    // A token works once: whatever the answer, the next try needs a new one
    setTries((n) => n + 1);
    return token;
  }
  return { take, tries, setToken };
}
