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
import { t } from './text';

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
        <h1 className="page-title">{shown ? shown.name : t('coachScreen.yourPt')}</h1>
        {shown && (
          <p className="row-sub">
            {pt
              ? t('coachScreen.yourPtSince', { date: shortDate(pt.since) })
              : t('coachScreen.ended', { date: shortDate(shown.endedAt) })}
          </p>
        )}
      </div>
      {data === undefined && !error && <Skeleton cards={1} />}
      <ErrorMsg>{error || message}</ErrorMsg>
      {pt && (
        <section className="card hero" aria-labelledby="pt-messages">
          <div className="section-head split-head">
            <h2 id="pt-messages" className="section-title">
              {t('coachScreen.messages')}
            </h2>
            {unreadIn(unread, pt.id) > 0 && (
              <span className="count">
                {t('coachScreen.new', { number: unreadIn(unread, pt.id) })}
              </span>
            )}
          </div>
          {pt.last ? (
            <>
              <p className="chat-last">
                <strong>{pt.last.mine ? t('coachScreen.you') : first}</strong>
                <span className="row-sub">{whenText(pt.last.sentAt)}</span>
              </p>
              <p className="chat-peek">{pt.last.text || DELETED}</p>
            </>
          ) : (
            <p className="row-sub explain">
              {t('coachScreen.noMessagesYetSayHello', { name: first })}
            </p>
          )}
          <div className="card-actions">
            <button className="pill-btn filled" type="button" onClick={() => setOpen(pt)}>
              {t('coachScreen.openMessages')}
            </button>
          </div>
        </section>
      )}
      {pt && <PushCard token={token} who={first} />}
      {pt && (
        <section className="card pt-sees" aria-labelledby="pt-sees">
          <div className="section-head split-head">
            <h2 id="pt-sees" className="section-title">
              {t('coachScreen.whatTheyCanSee')}
            </h2>
            <button
              className="ghost-btn danger"
              type="button"
              onClick={() => setEnding(true)}
              disabled={loading}
            >
              {t('coachScreen.endCoaching')}
            </button>
          </div>
          <p className="row-sub explain">{t('coachScreen.yourWorkoutsFoodLogAnd')}</p>
          <p className="row-sub explain">
            {t('coachScreen.yourMessagesAreBetweenYou', { name: first })}
          </p>
        </section>
      )}
      {past.map((p) => (
        <section className="card" key={p.id} aria-labelledby={`past-${p.id}`}>
          <h2 id={`past-${p.id}`} className="section-title">
            {p === shown
              ? t('coachScreen.messages')
              : t('coachScreen.messagesWith', { name: p.name })}
          </h2>
          <p className="row-sub">
            {p !== shown
              ? t('coachScreen.coachingEndedCantSeeThese', {
                  date: shortDate(p.endedAt),
                  name: firstName(p.name),
                })
              : t('coachScreen.cantSeeTheseOrWrite', { name: firstName(p.name) })}
          </p>
          <div className="card-actions">
            <button
              className="outline-btn danger"
              type="button"
              onClick={() => setDeleting(p)}
              disabled={loading}
            >
              {t('coachScreen.delete')}
            </button>
            <button className="outline-btn" type="button" onClick={() => setOpen(p)}>
              {t('coachScreen.readMessages')}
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
          title={t('coachScreen.stopBeingCoachedBy', { name: pt.name })}
          body={t('coachScreen.theyllStopSeeingYourWorkouts')}
          confirmLabel={t('coachScreen.end')}
          danger
          onConfirm={end}
          onCancel={() => setEnding(false)}
        />
      )}
      {deleting && (
        <ConfirmDialog
          title={t('coachScreen.deleteYourMessagesWith', { name: deleting.name })}
          body={
            pt || past.length > 1
              ? t('coachScreen.theyGoForGood')
              : t('coachScreen.theyGoForGoodAnd')
          }
          confirmLabel={t('coachScreen.delete')}
          danger
          onConfirm={clear}
          onCancel={() => setDeleting(null)}
        />
      )}
    </main>
  );
}
