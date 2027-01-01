import { useState } from 'react';
import { sendSupport } from './api';
import ErrorMsg from './ErrorMsg';
import FieldError from './FieldError';
import FieldMark from './FieldMark';
import Notice from './Notice';
import useFieldError from './useFieldError';
import Segmented from './Segmented';
import useSubmit from './useSubmit';
import { t } from './text';

// What the message is about: the label over the box, and what to write in it. An idea's email starts
// with "Idea: ", so support can tell them apart
const KINDS = {
  problem: {
    name: t('supportForm.aProblem'),
    label: t('supportForm.whatWentWrong'),
    hint: t('supportForm.whatYouWereDoingAnd'),
    blank: t('supportForm.writeWhatWentWrong'),
    start: '',
  },
  idea: {
    name: t('supportForm.anIdea'),
    label: t('supportForm.whatWouldYouLikeTo'),
    hint: t('supportForm.whatItWouldDoFor'),
    blank: t('supportForm.writeYourIdea'),
    start: t('supportForm.idea'),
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
      <Segmented
        legend={t('supportForm.whatsItAbout')}
        name="support-kind"
        options={Object.entries(KINDS).map(([value, { name }]) => [value, name])}
        value={kind}
        onChange={setKind}
      />
      <div className="field">
        <label htmlFor="support-text">
          {about.label}
          <FieldMark error={error} shown={shown} blank={!text} />
        </label>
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
      <p className="row-sub">
        {t('supportForm.wellReplyTo', { email: email ?? t('supportForm.yourEmail') })}
      </p>
      <ErrorMsg>{message}</ErrorMsg>
      {sent && <Notice>{t('supportForm.sentWellGetBackTo')}</Notice>}
      <button className="login-btn" type="submit" disabled={loading}>
        {loading ? t('supportForm.sending') : t('supportForm.send')}
      </button>
    </form>
  );
}
