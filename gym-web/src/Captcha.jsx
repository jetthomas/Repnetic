import { useEffect, useRef } from 'react';
import { useTheme } from './theme';
import { captchaOn, loadTurnstile, siteKey } from './turnstile';

// Usually just a tick once Cloudflare is sure a person is here; a puzzle only when it isn't.
// onToken gets the token, or '' once it expires. A token works once: give the captcha a new key
// after each send for a fresh one
export default function Captcha({ onToken }) {
  const box = useRef(null);
  const theme = useTheme();
  useEffect(() => {
    if (!captchaOn) return;
    let id;
    let gone = false;
    loadTurnstile().then((t) => {
      if (gone) return;
      id = t.render(box.current, {
        sitekey: siteKey,
        theme,
        callback: onToken,
        'expired-callback': () => onToken(''),
        'error-callback': () => onToken(''),
      });
    });
    return () => {
      gone = true;
      if (id !== undefined) window.turnstile.remove(id);
      onToken('');
    };
  }, [theme, onToken]);
  return captchaOn && <div ref={box} className="captcha" />;
}
