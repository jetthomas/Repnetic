import { useState } from 'react';
import { getMarketing } from './api';
import ErrorMsg from './ErrorMsg';
import splitOwnList from './ownList';
import Skeleton from './Skeleton';
import { t } from './text';
import useLoad from './useLoad';
import useModal, { closeOnBackdrop } from './useModal';
import useSubmit from './useSubmit';
import { dayMonth } from './week';

// What the law wants in every marketing email: who sent it, how to reach them, and a way to stop
const ENDING = `Sent by Jet Thomas, Repnetic, support@repnetic.app
Don't want these emails? Unsubscribe: https://repnetic.app/unsubscribe`;

// Overview's Marketing emails card. The emails are written and sent by hand, so this says who to send
// them to, who never to, and how to end them (gym-api marketing.rs)
export default function AdminMarketing({ token }) {
  const [open, setOpen] = useState(false);
  const { data: lists, error, reload } = useLoad(() => getMarketing(token), [token], 'marketing');
  return (
    <>
      <button
        className="card card-link"
        type="button"
        aria-haspopup="dialog"
        onClick={() => {
          setOpen(true);
          reload(); // someone may have unsubscribed since Overview opened
        }}
      >
        <span className="card-title">{t('adminMarketing.marketingEmails')}</span>
        {lists && (
          <span className="fold-note">
            {t('adminMarketing.saidYes', { n: lists.optedIn.length })}
          </span>
        )}
      </button>
      {open && (
        <MarketingSheet token={token} lists={lists} error={error} onClose={() => setOpen(false)} />
      )}
    </>
  );
}

function MarketingSheet({ token, lists, error, onClose }) {
  const ref = useModal();
  const [note, setNote] = useState(null); // { part, text }: how the last Copy went, under its title

  const copy = (part, text, says) =>
    navigator.clipboard.writeText(text).then(
      () => setNote({ part, text: says }),
      () => setNote({ part, text: t('adminMarketing.couldntCopy') }),
    );

  // A title, with Copy at its end when there's something to copy, and what it copies under it
  const part = (title, sub, children, copying) => (
    <section className="marketing-part" aria-label={title}>
      <div className="section-head split-head">
        <h3>{title}</h3>
        {copying?.text && (
          <button
            className="pill-btn"
            type="button"
            aria-label={copying.label}
            onClick={() => copy(title, copying.text, copying.says)}
          >
            {t('adminMarketing.copy')}
          </button>
        )}
      </div>
      {sub && <p className="row-sub">{sub}</p>}
      {note?.part === title && (
        <p className="row-sub" role="status">
          {note.text}
        </p>
      )}
      {children}
    </section>
  );

  const addresses = (list) =>
    list.length > 0 && (
      <ul className="list">
        {list.map((a) => (
          <li key={a.email} className="row static">
            <span className="row-text marketing-address">{a.email}</span>
            <span className="row-sub">{t('adminMarketing.since', { date: dayMonth(a.at) })}</span>
          </li>
        ))}
      </ul>
    );

  return (
    <dialog
      ref={ref}
      className="card-sheet"
      aria-labelledby="marketing-title"
      // Tapping outside closes it
      closedby="any"
      onCancel={onClose}
      onClick={closeOnBackdrop(onClose)}
    >
      <section className="card hero">
        <h2 id="marketing-title" className="card-title">
          {t('adminMarketing.marketingEmails')}
        </h2>
        <p className="row-sub">{t('adminMarketing.emailOnlyPeopleWho')}</p>
        <ErrorMsg>{error}</ErrorMsg>
        {lists === undefined && !error && <Skeleton lines={3} />}
        {lists && (
          <>
            {part(
              t('adminMarketing.saidYesTitle'),
              lists.optedIn.length === 0 && t('adminMarketing.nobodyYet'),
              addresses(lists.optedIn),
              {
                label: t('adminMarketing.copySaidYes'),
                text: lists.optedIn.map((a) => a.email).join(', '),
                says: t('adminMarketing.copiedPasteIntoBcc'),
              },
            )}
            {/* No Copy: pasted by mistake, it would email exactly the people who said no */}
            {part(
              t('adminMarketing.neverEmail'),
              lists.optedOut.length === 0
                ? t('adminMarketing.nobodyHasUnsubscribed')
                : t('adminMarketing.leaveTheseOut'),
              addresses(lists.optedOut),
            )}
          </>
        )}
        {part(
          t('adminMarketing.yourOwnList'),
          t('adminMarketing.pasteAddressesYouGathered'),
          <OwnList token={token} />,
        )}
        {part(
          t('adminMarketing.endEveryEmail'),
          null,
          <p className="marketing-ending">{ENDING}</p>,
          {
            label: t('adminMarketing.copyEnding'),
            text: ENDING,
            says: t('adminMarketing.copied'),
          },
        )}
        <div className="sheet-actions">
          <button className="pill-btn filled" type="button" onClick={onClose}>
            {t('adminMarketing.done')}
          </button>
        </div>
      </section>
    </dialog>
  );
}

// People the admin found or rang, such as gyms: pasted in, Check leaves only those who haven't said stop.
// Its one button is Copy only while the box holds a checked list
function OwnList({ token }) {
  const [text, setText] = useState('');
  const [note, setNote] = useState('');
  const [checked, setChecked] = useState(false);
  const { loading, message, run } = useSubmit();

  const check = () =>
    run(async () => {
      setNote('');
      // Asked for again, not the list on screen: someone may have unsubscribed since
      const { ok, out } = splitOwnList(text, (await getMarketing(token)).optedOut);
      if (ok.length + out.length === 0) return setNote(t('adminMarketing.noAddressesFound'));
      setText(ok.join('\n'));
      setChecked(ok.length > 0);
      setNote(
        [
          t('adminMarketing.leftToEmail', { n: ok.length }),
          out.length > 0
            ? t('adminMarketing.tookOut', { emails: out.join(', ') })
            : t('adminMarketing.nobodyOnItUnsubscribed'),
        ].join(' '),
      );
    });

  const copy = () =>
    navigator.clipboard.writeText(text.split('\n').join(', ')).then(
      () => setNote(t('adminMarketing.copiedPasteIntoBcc')),
      () => setNote(t('adminMarketing.couldntCopy')),
    );

  return (
    <div className="field marketing-own">
      <textarea
        rows={4}
        aria-label={t('adminMarketing.yourOwnList')}
        autoCapitalize="none"
        spellCheck={false}
        value={text}
        readOnly={loading}
        onChange={(e) => {
          setText(e.target.value);
          setChecked(false);
          setNote('');
        }}
      />
      <p className="row-sub marketing-address" role="status">
        {note}
      </p>
      <ErrorMsg>{message}</ErrorMsg>
      <button
        className="pill-btn"
        type="button"
        disabled={loading}
        aria-label={checked ? t('adminMarketing.copyOwnList') : undefined}
        onClick={checked ? copy : check}
      >
        {checked
          ? t('adminMarketing.copy')
          : loading
            ? t('adminMarketing.checking')
            : t('adminMarketing.check')}
      </button>
    </div>
  );
}
