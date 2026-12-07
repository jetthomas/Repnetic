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
  // Cloudflare's script didn't load (no signal); each Try again bumps tries, which loads it again
  const [failed, setFailed] = useState(false);
  const [tries, setTries] = useState(0);
  useEffect(() => {
    if (!captchaOn) return;
    let id;
    let gone = false;
    loadTurnstile().then(
      (t) => {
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
      },
      () => !gone && setFailed(true),
    );
    return () => {
      gone = true;
      if (id !== undefined) window.turnstile.remove(id);
      onToken('');
    };
  }, [theme, onToken, tries]);
  if (!captchaOn) return false;
  return (
    <>
      {failed && (
        <p className="msg error" role="alert">
          Couldn&apos;t load the robot check.{' '}
          <button
            className="link-btn"
            type="button"
            onClick={() => {
              setFailed(false);
              setTries(tries + 1);
            }}
          >
            Try again
          </button>
        </p>
      )}
      <div ref={box} className={asking ? 'captcha asking' : 'captcha'} />
    </>
  );
}
