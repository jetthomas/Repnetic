import { useState } from 'react';
import { sendSupport } from './api';
import ErrorMsg from './ErrorMsg';
import useFieldError from './useFieldError';
import useSubmit from './useSubmit';

// Account > Help: the member says what went wrong, and it's emailed to support, who reply to `email`
export default function SupportForm({ token, email }) {
  const [text, setText] = useState('');
  const [sent, setSent] = useState(false);
  const { loading, message, run } = useSubmit();
  // Not just after a send: the box is empty because the message went
  const error = text.trim() || sent ? '' : 'Write what went wrong.';
  const { shown, props } = useFieldError({
    error,
    errorId: 'support-text-error',
    onChange: (e) => {
      setSent(false);
      setText(e.target.value);
    },
  });

  function send(event) {
    event.preventDefault();
    setSent(false);
    if (!text.trim()) return; // Send again on the emptied box: the error shows instead
    run(async () => {
      await sendSupport(token, text);
      // Typed while it was sending? Keep that: it's a new message, not the one that went
      setText((now) => (now === text ? '' : now));
      setSent(true);
    });
  }

  return (
    <form className="card" onSubmit={send}>
      <div className="field">
        <label htmlFor="support-text">What went wrong?</label>
        <textarea
          id="support-text"
          rows={5}
          maxLength={2000}
          placeholder="What you were doing, and what happened"
          value={text}
          {...props}
        />
        {shown && (
          <p id="support-text-error" className="field-error">
            {error}
          </p>
        )}
      </div>
      <p className="row-sub">We’ll reply to {email ?? 'your email'}.</p>
      <ErrorMsg>{message}</ErrorMsg>
      {sent && (
        <p className="msg success" role="status">
          Sent. We’ll get back to you by email.
        </p>
      )}
      <button className="login-btn" type="submit" disabled={loading}>
        {loading ? 'Sending…' : 'Send'}
      </button>
    </form>
  );
}
