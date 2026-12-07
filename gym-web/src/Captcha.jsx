import { useEffect, useRef, useState } from 'react';
import { useTheme } from './theme';
import { captchaOn, loadTurnstile, siteKey } from './turnstile';

// Cloudflare checks out of sight; its box only shows, across the form, when it wants a click.
// onToken gets the token, or '' once it expires. A token works once: give the captcha a new key
// after each send for a fresh one
export default function Captcha({ onToken }) {
  const box = useRef(null);
  const theme = useTheme();
  // Cloudflare's box can't be styled, but the room above it can: only while it shows
  const [asking, setAsking] = useState(false);
  useEffect(() => {
    if (!captchaOn) return;
    let id;
    let gone = false;
    loadTurnstile().then((t) => {
      if (gone) return;
      id = t.render(box.current, {
        sitekey: siteKey,
        theme,
        size: 'flexible',
        appearance: 'interaction-only',
        'before-interactive-callback': () => setAsking(true),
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
  return captchaOn && <div ref={box} className={asking ? 'captcha asking' : 'captcha'} />;
}
