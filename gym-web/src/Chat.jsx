import { Fragment, useEffect, useRef, useState } from 'react';
import {
  deleteMessage,
  editMessage,
  getMessages,
  readMessages,
  reportChat,
  sendMessage,
} from './api';
import { DELETED, NEWS, dayLine, kept, timeText, withMessage, withPage } from './messages';
import ConfirmDialog from './ConfirmDialog';
import ErrorMsg from './ErrorMsg';
import { More } from './icons';
import { MenuSheet } from './MoreMenu';
import Notice from './Notice';
import useModal, { closeOnBackdrop } from './useModal';
import { onTouch } from './usePhone';
import useSubmit from './useSubmit';
import { t } from './text';

// Enough of a message to know it by
const short = (text) => (text.length > 40 ? `${text.slice(0, 40).trimEnd()}…` : text);

// The messages between a PT and a client, the same for both. id: the link's (dbo.Coaching);
// name: the other one's. past: known to have ended. onRead(id): their messages have been on screen
export default function Chat({ token, id, name, past, onRead, onClose }) {
  const ref = useModal();
  const list = useRef(null);
  const box = useRef(null);
  const [chat, setChat] = useState(null); // { messages, more, ended }
  const [gone, setGone] = useState(false); // the coaching ended, and this is the PT
  const [error, setError] = useState('');
  const [text, setText] = useState(() => kept.get(id)?.text ?? '');
  // [{ sendId, text, error }], error null while it's on its way. One left from last time may have
  // arrived after all; if so it's in the chat, and isn't shown twice
  const [unsent, setUnsent] = useState(
    () => kept.get(id)?.unsent.map((m) => ({ ...m, error: m.error ?? t('chat.notSent') })) ?? [],
  );
  const [menu, setMenu] = useState(null); // the member's own message whose ⋯ was tapped
  const [editing, setEditing] = useState(null); // { id, was, text }, in the box in place of `text`
  const [deleting, setDeleting] = useState(null); // the message Delete was picked for
  const changing = useSubmit();
  const [reporting, setReporting] = useState(false);
  const [reported, setReported] = useState(false);
  const older = useSubmit();
  const first = name.split(' ')[0];

  useEffect(() => {
    kept.set(id, { text, unsent });
  }, [id, text, unsent]);

  // With a keyboard on the desk, straight to typing. On a phone the keyboard waits for a tap
  useEffect(() => {
    if (!onTouch()) box.current?.focus();
  }, []);

  // Looks as it opens, back on screen, and as something happens in a chat (NEWS)
  useEffect(() => {
    let last = 0; // an older look's answer, come late, never replaces a newer one's
    const look = async () => {
      // Not while the phone is away: nobody has read them
      if (document.visibilityState !== 'visible') return;
      const mine = ++last;
      try {
        const page = await getMessages(token, id);
        if (mine !== last) return;
        setChat((old) => withPage(old, page));
        setError('');
        const theirs = page.messages.filter((m) => !m.mine && !m.readAt);
        // If that fails, the next look finds them unread again and says so again
        if (theirs.length)
          readMessages(token, id, theirs.at(-1).id).then(
            () => onRead(id),
            () => {},
          );
      } catch (err) {
        if (mine !== last) return;
        if (err.status === 404) {
          setGone(true);
          stop();
        } else setError(err.message);
      }
    };
    const stop = () => {
      last = -1;
      document.removeEventListener('visibilitychange', look);
      window.removeEventListener(NEWS, look);
    };
    document.addEventListener('visibilitychange', look);
    window.addEventListener(NEWS, look);
    look();
    return stop;
  }, [token, id, onRead]);

  // Edit was picked: the cursor goes to the box with the message in it
  const editingId = editing?.id;
  useEffect(() => {
    if (editingId) box.current?.focus();
  }, [editingId]);

  // One after the other, or two sent quickly could arrive the wrong way round
  const queue = useRef(Promise.resolve());
  function deliver(m) {
    setUnsent((all) => all.map((x) => (x.sendId === m.sendId ? { ...x, error: null } : x)));
    queue.current = queue.current.then(async () => {
      try {
        const sent = await sendMessage(token, id, m.text, m.sendId);
        setChat((c) => withMessage(c ?? { messages: [], more: false, ended: false }, sent));
        setUnsent((all) => all.filter((x) => x.sendId !== m.sendId));
      } catch (err) {
        // No status = no signal. Anything else, the API says what's wrong
        const why = err.status ? err.message : t('chat.notSent');
        setUnsent((all) => all.map((x) => (x.sendId === m.sendId ? { ...x, error: why } : x)));
      }
    });
  }

  const change = (action) =>
    changing.run(async () => {
      const now = await action();
      setChat((c) => withMessage(c, now));
    });

  function send(event) {
    event.preventDefault();
    if (editing) {
      const words = editing.text.trim();
      if (!words) return;
      if (words === editing.was) {
        setEditing(null);
        return;
      }
      change(async () => {
        const now = await editMessage(token, id, editing.id, words);
        setEditing(null);
        return now;
      });
      return;
    }
    const m = { sendId: crypto.randomUUID(), text: text.trim(), error: null };
    if (!m.text) return;
    setUnsent((all) => [...all, m]);
    setText('');
    setReported(false);
    list.current.scrollTop = 0; // the bottom: the list runs up from it (index.css)
    deliver(m);
  }

  const showOlder = () =>
    older.run(async () => {
      const page = await getMessages(token, id, chat.messages[0].id);
      setChat((c) => ({ ...c, messages: [...page.messages, ...c.messages], more: page.more }));
    });

  const messages = chat?.messages ?? [];
  const waiting = unsent.filter((u) => !messages.some((m) => m.sendId === u.sendId));
  const ended = past || chat?.ended;
  const canWrite = !gone && !ended;
  // "Read" goes under the last of the member's own that was, "Sent" under the last of all until it is
  const lastRead = messages.findLast((m) => m.mine && m.text && m.readAt)?.id;
  const lastMine = messages.findLast((m) => m.mine && m.text)?.id;
  const typed = editing ? editing.text : text;
  const left = 2000 - typed.length;
  // "May have": they could have opened it since the last look
  const seen = (m) =>
    messages.find((x) => x.id === m.id)?.readAt
      ? t('chat.hasAlreadyReadThisMessage', { name: first })
      : t('chat.mayHaveAlreadySeenThis', { name: first });

  return (
    <>
      <dialog
        ref={ref}
        className="sheet chat"
        aria-labelledby="chat-title"
        closedby="any"
        onClick={closeOnBackdrop(onClose)}
        onCancel={onClose}
      >
        <div className="section-head split-head">
          <h2 id="chat-title">{name}</h2>
          <div className="head-actions">
            {messages.length > 0 && !gone && (
              <button className="ghost-btn" type="button" onClick={() => setReporting(true)}>
                {t('chat.report')}
              </button>
            )}
            <button className="pill-btn" type="button" onClick={onClose}>
              {t('chat.close')}
            </button>
          </div>
        </div>
        {/* Focusable, so a keyboard can scroll it; a screen reader says new ones as they come */}
        <div
          ref={list}
          className="chat-scroll"
          role="log"
          aria-label={t('chat.messages')}
          tabIndex={0}
        >
          <div className="chat-list">
            {gone && <p className="chat-empty">{t('chat.thisChatHasEnded')}</p>}
            {!gone && chat && !messages.length && !waiting.length && (
              <p className="chat-empty">{t('chat.noMessagesYetSayHello', { name: first })}</p>
            )}
            {!gone && !chat && !error && <p className="chat-empty">{t('chat.loadingMessages')}</p>}
            {!gone && chat?.more && (
              <button
                className="ghost-btn chat-older"
                type="button"
                onClick={showOlder}
                disabled={older.loading}
              >
                {older.loading ? t('chat.loading') : t('chat.showEarlierMessages')}
              </button>
            )}
            <ErrorMsg>{older.message}</ErrorMsg>
            {!gone &&
              messages.map((m, i) => {
                const day = dayLine(m.sentAt);
                const next = messages[i + 1];
                const end = !next || next.mine !== m.mine || dayLine(next.sentAt) !== day;
                const receipt =
                  m.id === lastRead
                    ? t('chat.read', { time: timeText(m.readAt) })
                    : m.id === lastMine && m.id > (lastRead ?? 0) && t('chat.sent');
                const mine = m.mine ? ' mine' : '';
                return (
                  <Fragment key={m.id}>
                    {(!i || dayLine(messages[i - 1].sentAt) !== day) && (
                      <p className="chat-day">{day}</p>
                    )}
                    <div className={`bubble-row${mine}`}>
                      {m.mine && m.text && canWrite && (
                        <button
                          className="ghost-btn icon"
                          type="button"
                          aria-label={t('chat.moreFor', { short: short(m.text) })}
                          aria-haspopup="dialog"
                          onClick={() => setMenu(m)}
                        >
                          <More />
                        </button>
                      )}
                      <p className={`bubble${mine}${end ? ' end' : ''}${m.text ? '' : ' deleted'}`}>
                        <span className="visually-hidden">{m.mine ? t('chat.you') : first}: </span>
                        {m.text || DELETED}
                      </p>
                    </div>
                    {(end || receipt || (m.edited && m.text)) && (
                      <p className={`bubble-time${mine}`}>
                        {end && <span>{timeText(m.sentAt)}</span>}
                        {m.edited && m.text && <span>{t('chat.edited')}</span>}
                        {receipt && <strong>{receipt}</strong>}
                      </p>
                    )}
                  </Fragment>
                );
              })}
            {!gone &&
              waiting.map((m) => (
                <Fragment key={m.sendId}>
                  <div className="bubble-row mine">
                    <p className="bubble mine end">
                      <span className="visually-hidden">{t('chat.you2')} </span>
                      {m.text}
                    </p>
                  </div>
                  {m.error ? (
                    <p className="bubble-time mine bad">
                      <span>{m.error}</span>
                      {canWrite && (
                        <button
                          className="ghost-btn danger"
                          type="button"
                          onClick={() => deliver(m)}
                        >
                          {t('chat.tryAgain')}
                        </button>
                      )}
                      <button
                        className="ghost-btn"
                        type="button"
                        onClick={() => setUnsent((all) => all.filter((x) => x !== m))}
                      >
                        {t('chat.delete')}
                      </button>
                    </p>
                  ) : (
                    <p className="bubble-time mine">{t('chat.sending')}</p>
                  )}
                </Fragment>
              ))}
          </div>
        </div>
        <ErrorMsg>{!gone && error}</ErrorMsg>
        {reported && <Notice>{t('chat.reportSentWellReadIt')}</Notice>}
        <ErrorMsg>{changing.message}</ErrorMsg>
        {canWrite && editing && (
          <div className="chat-editing">
            <p id="chat-warning" role="status">
              <strong>{t('chat.editing')}</strong> {seen(editing)}
            </p>
            <button
              className="ghost-btn"
              type="button"
              onClick={() => {
                setEditing(null);
                changing.setMessage('');
              }}
            >
              {t('chat.cancel')}
            </button>
          </div>
        )}
        {canWrite && (
          <form className="chat-box" onSubmit={send}>
            <textarea
              ref={box}
              rows={2}
              maxLength={2000}
              aria-label={editing ? t('chat.editYourMessage') : t('chat.message', { name: first })}
              aria-describedby={editing ? 'chat-warning' : undefined}
              placeholder={t('chat.message', { name: first })}
              value={typed}
              onChange={(e) =>
                editing ? setEditing({ ...editing, text: e.target.value }) : setText(e.target.value)
              }
              onKeyDown={(e) => {
                // With a mouse and keyboard, Enter sends and Shift+Enter starts a line. A phone's
                // Enter always starts one. isComposing: Enter picking a word in Japanese, say
                if (
                  e.key === t('chat.enter') &&
                  !e.shiftKey &&
                  !e.nativeEvent.isComposing &&
                  !onTouch()
                )
                  send(e);
              }}
            />
            <button
              className="pill-btn filled"
              type="submit"
              disabled={!typed.trim() || (!!editing && changing.loading)}
              // Keeps the cursor in the box, so a phone's keyboard stays up for the next one
              onMouseDown={(e) => e.preventDefault()}
            >
              {editing ? t('chat.save') : t('chat.send')}
            </button>
          </form>
        )}
        {canWrite && left < 100 && (
          <p className="row-sub" role="status">
            {t('chat.charactersLeft', { number: left })}
          </p>
        )}
        {ended && <p className="chat-over">{t('chat.coachingHasEndedSoNo')}</p>}
      </dialog>
      {menu && (
        <MenuSheet
          name={`“${short(menu.text)}”`}
          onClose={() => setMenu(null)}
          actions={[
            [t('chat.edit'), () => setEditing({ id: menu.id, was: menu.text, text: menu.text })],
            [t('chat.delete'), () => setDeleting(menu), true],
          ]}
        />
      )}
      {deleting && (
        <ConfirmDialog
          title={t('chat.deleteThisMessage')}
          body={t('chat.itGoesForBothOf', { seen: seen(deleting), deleted: DELETED })}
          confirmLabel={t('chat.delete')}
          danger
          onConfirm={() => {
            const { id: message } = deleting;
            setDeleting(null);
            if (editing?.id === message) setEditing(null);
            change(() => deleteMessage(token, id, message));
          }}
          onCancel={() => setDeleting(null)}
        />
      )}
      {reporting && (
        <ReportDialog
          token={token}
          id={id}
          name={name}
          onSent={() => {
            setReporting(false);
            setReported(true);
          }}
          onClose={() => setReporting(false)}
        />
      )}
    </>
  );
}

function ReportDialog({ token, id, name, onSent, onClose }) {
  const ref = useModal();
  const [why, setWhy] = useState('');
  const { loading, message, run } = useSubmit();
  function send(event) {
    event.preventDefault();
    run(async () => {
      await reportChat(token, id, why);
      onSent();
    });
  }
  return (
    <dialog
      ref={ref}
      className="sheet report-chat"
      aria-labelledby="report-title"
      onCancel={onClose}
    >
      <form onSubmit={send}>
        <h2 id="report-title">{t('chat.report2', { name })}</h2>
        <p>{t('chat.theLast50MessagesHere', { name: name.split(' ')[0] })}</p>
        <div className="field">
          <label htmlFor="report-why">{t('chat.whatsWrongOptional')}</label>
          <textarea
            id="report-why"
            rows={3}
            maxLength={1000}
            value={why}
            onChange={(e) => setWhy(e.target.value)}
          />
        </div>
        <ErrorMsg>{message}</ErrorMsg>
        <div className="sheet-actions">
          <button className="pill-btn" type="button" onClick={onClose}>
            {t('chat.cancel')}
          </button>
          <button className="pill-btn filled" type="submit" disabled={loading}>
            {loading ? t('chat.sending') : t('chat.sendReport')}
          </button>
        </div>
      </form>
    </dialog>
  );
}
