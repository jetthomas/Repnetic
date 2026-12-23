import { useState } from 'react';
import { sendSupport } from './api';
import ErrorMsg from './ErrorMsg';
import FieldError from './FieldError';
import Notice from './Notice';
import useFieldError from './useFieldError';
import useSubmit from './useSubmit';

// What the message is about: the label over the box, and what to write in it. An idea's email starts
// with "Idea: ", so support can tell them apart
const KINDS = {
  problem: {
    name: 'A problem',
    label: 'What went wrong?',
    hint: 'What you were doing, and what happened',
    blank: 'Write what went wrong.',
    start: '',
  },
  idea: {
    name: 'An idea',
    label: 'What would you like to see?',
    hint: 'What it would do for you',
    blank: 'Write your idea.',
    start: 'Idea: ',
  },
};

// Account > Help: the member reports a problem or sends an idea, and it's emailed to support, who reply
// to `email`
export default function SupportForm({ token, email }) {
  const [kind, setKind] = useState('problem');
  const about = KINDS[kind];
  const [text, setText] = useState('');
  const [sent, setSent] = useState(false);
  const { loading, message, run } = useSubmit();
  // Not just after a send: the box is empty because the message went
  const error = text.trim() || sent ? '' : about.blank;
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
      await sendSupport(token, about.start + text);
      // Typed while it was sending? Keep that: it's a new message, not the one that went
      setText((now) => (now === text ? '' : now));
      setSent(true);
    });
  }

  return (
    <form className="card" onSubmit={send}>
      <fieldset className="field">
        <legend>What’s it about?</legend>
        <div className="segmented">
          {Object.entries(KINDS).map(([value, { name }]) => (
            <label key={value}>
              <input
                type="radio"
                name="support-kind"
                value={value}
                checked={kind === value}
                onChange={() => setKind(value)}
              />
              {name}
            </label>
          ))}
        </div>
      </fieldset>
      <div className="field">
        <label htmlFor="support-text">{about.label}</label>
        <textarea
          id="support-text"
          rows={5}
          maxLength={2000 - about.start.length}
          placeholder={about.hint}
          value={text}
          {...props}
        />
        <FieldError id="support-text-error" shown={shown}>
          {error}
        </FieldError>
      </div>
      <p className="row-sub">We’ll reply to {email ?? 'your email'}.</p>
      <ErrorMsg>{message}</ErrorMsg>
      {sent && <Notice>Sent. We’ll get back to you by email.</Notice>}
      <button className="login-btn" type="submit" disabled={loading}>
        {loading ? 'Sending…' : 'Send'}
      </button>
    </form>
  );
}
