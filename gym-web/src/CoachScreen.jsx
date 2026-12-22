import { useEffect, useState } from 'react';
import { answerCoach, deleteChat, getMyCoach } from './api';
import Chat from './Chat';
import { DELETED, NEWS, whenText } from './messages';
import ConfirmDialog from './ConfirmDialog';
import ErrorMsg from './ErrorMsg';
import PushCard from './PushCard';
import Skeleton from './Skeleton';
import useLoad from './useLoad';
import useSubmit from './useSubmit';
import { unreadIn } from './useUnread';
import { shortDate } from './week';

const firstName = (name) => name.split(' ')[0];

// A member's PT: who, since when, their messages, what they can see, and End. Once it has ended the
// messages stay here, to read or delete, and the page goes with the last of them.
// unread: useUnread's. onChanged({ hasPt, pastPt }): the PT ended, or a chat was deleted.
// tapped: the chat of a notification that was tapped, open until onTapped()
export default function CoachScreen({ token, unread, onRead, onChanged, tapped, onTapped }) {
  const { data, error, setData, reload } = useLoad(() => getMyCoach(token), [token], 'my-coach');
  // Again as something happens in the chat, for the newest message shown on the card
  useEffect(() => {
    window.addEventListener(NEWS, reload);
    return () => window.removeEventListener(NEWS, reload);
  }, [reload]);
  const [ending, setEnding] = useState(false);
  const [deleting, setDeleting] = useState(null); // the past PT whose messages Delete was pressed for
  const [open, setOpen] = useState(null); // whose messages are open
  const { loading, message, run } = useSubmit();
  const pt = data?.active;
  const past = data?.past ?? [];
  // The page is one PT's: the one they have, or the only one they had
  const shown = pt ?? (past.length === 1 ? past[0] : null);
  const first = pt && firstName(pt.name);
  const chat = tapped && pt?.id === tapped ? pt : open;

  // The dialogs close first, so a failure shows on the page, not behind the dialog
  function end() {
    setEnding(false);
    run(async () => {
      await answerCoach(token, pt.id, 'end');
      const left = pt.last ? [{ ...pt, endedAt: new Date().toISOString() }, ...past] : past;
      setData((d) => ({ ...d, active: null, past: left })); // ended, whatever the profile says next
      onChanged({ hasPt: false, pastPt: left.length > 0 });
    });
  }
  function clear() {
    const gone = deleting;
    setDeleting(null);
    run(async () => {
      await deleteChat(token, gone.id);
      const left = past.filter((p) => p.id !== gone.id);
      setData((d) => ({ ...d, past: left }));
      onChanged({ hasPt: !!pt, pastPt: left.length > 0 });
    });
  }

  return (
    <main className="admin-content">
      <div className="page-head">
        <h1 className="page-title">{shown ? shown.name : 'Your PT'}</h1>
        {shown && (
          <p className="row-sub">
            {pt ? `Your PT since ${shortDate(pt.since)}` : `Ended ${shortDate(shown.endedAt)}`}
          </p>
        )}
      </div>
      {data === undefined && !error && <Skeleton cards={1} />}
      <ErrorMsg>{error || message}</ErrorMsg>
      {pt && (
        <section className="card hero" aria-labelledby="pt-messages">
          <div className="section-head split-head">
            <h2 id="pt-messages" className="section-title">
              Messages
            </h2>
            {unreadIn(unread, pt.id) > 0 && (
              <span className="count">{unreadIn(unread, pt.id)} new</span>
            )}
          </div>
          {pt.last ? (
            <>
              <p className="chat-last">
                <strong>{pt.last.mine ? 'You' : first}</strong>
                <span className="row-sub">{whenText(pt.last.sentAt)}</span>
              </p>
              <p className="chat-peek">{pt.last.text || DELETED}</p>
            </>
          ) : (
            <p className="row-sub">No messages yet. Say hello, or ask {first} a question.</p>
          )}
          <div className="card-actions">
            <button className="pill-btn filled" type="button" onClick={() => setOpen(pt)}>
              Open messages
            </button>
          </div>
        </section>
      )}
      {pt && <PushCard token={token} who={first} />}
      {pt && (
        <section className="card pt-sees" aria-labelledby="pt-sees">
          <div className="section-head split-head">
            <h2 id="pt-sees" className="section-title">
              What they can see
            </h2>
            <button
              className="ghost-btn danger"
              type="button"
              onClick={() => setEnding(true)}
              disabled={loading}
            >
              End coaching
            </button>
          </div>
          <p className="row-sub">
            Your workouts, food log and weigh-ins. They can change your routines and calorie
            targets. Your water, body measurements and profile photo stay private.
          </p>
          <p className="row-sub">
            Your messages are between you and {first}. The Repnetic team only reads them if one of
            you reports them.
          </p>
        </section>
      )}
      {past.map((p) => (
        <section className="card" key={p.id} aria-labelledby={`past-${p.id}`}>
          <h2 id={`past-${p.id}`} className="section-title">
            {p === shown ? 'Messages' : `Messages with ${p.name}`}
          </h2>
          <p className="row-sub">
            {p !== shown && `Coaching ended ${shortDate(p.endedAt)}. `}
            {firstName(p.name)} can’t see these or write to you any more. They’re yours to keep or
            delete.
          </p>
          <div className="card-actions">
            <button
              className="outline-btn danger"
              type="button"
              onClick={() => setDeleting(p)}
              disabled={loading}
            >
              Delete
            </button>
            <button className="outline-btn" type="button" onClick={() => setOpen(p)}>
              Read messages
            </button>
          </div>
        </section>
      ))}
      {chat && (
        <Chat
          key={chat.id}
          token={token}
          id={chat.id}
          name={chat.name}
          past={!!chat.endedAt}
          onRead={onRead}
          onClose={() => {
            setOpen(null);
            if (tapped) onTapped();
            reload();
          }}
        />
      )}
      {ending && pt && (
        <ConfirmDialog
          title={`Stop being coached by ${pt.name}?`}
          body="They’ll stop seeing your workouts, food and messages, and won’t be able to invite you again. Routines they made stay yours, and you can still read the messages."
          confirmLabel="End"
          danger
          onConfirm={end}
          onCancel={() => setEnding(false)}
        />
      )}
      {deleting && (
        <ConfirmDialog
          title={`Delete your messages with ${deleting.name}?`}
          body={
            pt || past.length > 1
              ? 'They go for good.'
              : 'They go for good, and the PT tab goes with them.'
          }
          confirmLabel="Delete"
          danger
          onConfirm={clear}
          onCancel={() => setDeleting(null)}
        />
      )}
    </main>
  );
}
