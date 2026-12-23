import Captcha from './Captcha';

// The end of each form reached from Log in: the way back, and the captcha. captcha: useCaptcha's
export default function LoginFoot({ onBack, loading, captcha, message }) {
  return (
    <>
      <button className="link-btn" type="button" onClick={() => onBack()} disabled={loading}>
        Back to login
      </button>
      <Captcha key={captcha.tries} onToken={captcha.setToken} message={message} />
    </>
  );
}
