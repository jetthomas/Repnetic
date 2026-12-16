import { useState } from 'react';
import {
  addUpcoming,
  endAnnouncement,
  getAnnouncement,
  getUpcoming,
  postAnnouncement,
  removeUpcoming,
} from './api';
import ConfirmDialog from './ConfirmDialog';
import ErrorMsg from './ErrorMsg';
import Field from './Field';
import FieldError from './FieldError';
import { ChevronRight } from './icons';
import Skeleton from './Skeleton';
import useFieldError from './useFieldError';
import useLoad from './useLoad';
import useModal, { closeOnBackdrop } from './useModal';
import useSubmit from './useSubmit';

// Overview's What's new and What's coming up cards (notices.rs). Like Discount codes, each looks like
// a closed fold and opens in a pop-up. Posting needs no redeploy: members get them from the API
export default function AdminNotices({ token }) {
  const [open, setOpen] = useState(null); // 'announcement' or 'upcoming'
  const announcement = useLoad(() => getAnnouncement(token), [token], 'admin-announcement');
  const upcoming = useLoad(() => getUpcoming(token), [token], 'upcoming');
  const count = upcoming.data?.length;
  const card = (which, title, note) => (
    <button
      className="card card-link"
      type="button"
      aria-haspopup="dialog"
      onClick={() => setOpen(which)}
    >
      <span className="card-title">{title}</span>
      {note && <span className="fold-note">{note}</span>}
      <ChevronRight size={18} />
    </button>
  );
  const close = () => setOpen(null);
  return (
    <>
      {card(
        'announcement',
        'What’s new',
        announcement.data !== undefined && (announcement.data ? 'Live' : 'None live'),
      )}
      {card(
        'upcoming',
        'What’s coming up',
        count !== undefined && (count ? `${count} ${count === 1 ? 'item' : 'items'}` : 'None yet'),
      )}
      {open === 'announcement' && (
        <AnnouncementSheet token={token} {...announcement} onClose={close} />
      )}
      {open === 'upcoming' && <UpcomingSheet token={token} {...upcoming} onClose={close} />}
    </>
  );
}

// The pop-up both open in: a title, a line under it, Add or New at the right, then the body
// `done`: Done at the bottom, as on Discount codes; not while a form has its own Cancel
function NoticeSheet({ id, title, sub, addLabel, onAdd, done, onClose, children }) {
  const ref = useModal();
  return (
    <dialog
      ref={ref}
      className="card-sheet"
      aria-labelledby={id}
      closedby="any"
      onCancel={onClose}
      onClick={closeOnBackdrop(onClose)}
    >
      <section className="card hero">
        <div className="section-head split-head">
          <div>
            <h2 id={id} className="card-title">
              {title}
            </h2>
            <p className="row-sub">{sub}</p>
          </div>
          {onAdd && (
            <button className="pill-btn filled" type="button" onClick={onAdd}>
              {addLabel}
            </button>
          )}
        </div>
        {children}
        {done && (
          <div className="sheet-actions">
            <button className="pill-btn filled" type="button" onClick={onClose}>
              Done
            </button>
          </div>
        )}
      </section>
    </dialog>
  );
}

function AnnouncementSheet({ token, data: live, error, setData, onClose }) {
  const [making, setMaking] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [note, setNote] = useState('');
  const end = useSubmit();

  function takeDown() {
    setConfirming(false);
    end.run(async () => {
      await endAnnouncement(token);
      setData(null);
      setNote('Taken down. Members who hadn’t seen it won’t now.');
    });
  }

  return (
    <NoticeSheet
      id="announcement-sheet-title"
      title="What’s new"
      sub="Every member sees it once, the next time they open the app."
      addLabel="New"
      // Only once the live one is in, so the form can say it replaces it
      onAdd={!making && live !== undefined && (() => setMaking(true))}
      done={!making}
      onClose={onClose}
    >
      {making ? (
        <NoticeForm
          idPrefix="announcement"
          autoFocus
          bodyLabel="Message"
          bodyMax={500}
          lines
          submitLabel="Post"
          hint={live && 'This replaces the one that’s live now.'}
          save={(notice) => postAnnouncement(token, notice)}
          onSaved={(made) => {
            setData(made);
            setNote('');
            setMaking(false);
          }}
          onCancel={() => setMaking(false)}
        />
      ) : (
        <>
          <ErrorMsg>{end.message || error}</ErrorMsg>
          {live === undefined && !error && <Skeleton lines={2} />}
          {live === null && (
            <p className="row-sub notice-list" role="status">
              {note || 'Nothing live. Post one when you release something new.'}
            </p>
          )}
          {live && (
            <ul className="list notice-list">
              <li className="row static">
                <span className="row-text">
                  <span className="notice-title">
                    {live.title}
                    <span className="badge success">Live</span>
                  </span>
                  <span className="row-sub notice-body">{live.body}</span>
                  <span className="row-sub">Posted {posted(live.postedAt)}</span>
                </span>
                <button
                  className="pill-btn danger"
                  type="button"
                  disabled={end.loading}
                  onClick={() => setConfirming(true)}
                >
                  Take down
                </button>
              </li>
            </ul>
          )}
        </>
      )}
      {confirming && (
        <ConfirmDialog
          title="Take it down?"
          body="Members who haven’t seen it yet won’t see it."
          confirmLabel="Take down"
          danger
          onConfirm={takeDown}
          onCancel={() => setConfirming(false)}
        />
      )}
    </NoticeSheet>
  );
}

function UpcomingSheet({ token, data: items, error, setData, onClose }) {
  const [making, setMaking] = useState(false);
  const remove = useSubmit();

  return (
    <NoticeSheet
      id="upcoming-sheet-title"
      title="What’s coming up"
      sub="Members see this list in Account, under Help."
      addLabel="Add"
      onAdd={!making && items !== undefined && (() => setMaking(true))}
      done={!making}
      onClose={onClose}
    >
      {making && (
        <NoticeForm
          idPrefix="upcoming"
          bodyLabel="One line about it"
          bodyMax={200}
          submitLabel="Add"
          save={(item) => addUpcoming(token, item)}
          onSaved={(made) => {
            setData((list) => [...list, made]);
            setMaking(false);
          }}
          onCancel={() => setMaking(false)}
        />
      )}
      <ErrorMsg>{remove.message || error}</ErrorMsg>
      {items === undefined && !error && <Skeleton lines={3} />}
      {items?.length === 0 && !making && (
        <p className="row-sub notice-list">Nothing listed. Members see “Nothing announced yet.”</p>
      )}
      {items?.length > 0 && (
        <ul className="list notice-list">
          {items.map((i) => (
            <li key={i.id} className="row static">
              <span className="row-text">
                <span className="notice-title">{i.title}</span>
                <span className="row-sub">{i.body}</span>
              </span>
              <button
                className="pill-btn danger"
                type="button"
                aria-label={`Remove ${i.title}`}
                disabled={remove.loading}
                onClick={() =>
                  remove.run(async () => {
                    try {
                      await removeUpcoming(token, i.id);
                    } catch (err) {
                      if (err.status !== 404) throw err; // removed on another screen: gone either way
                    }
                    setData((list) => list.filter((x) => x.id !== i.id));
                  })
                }
              >
                Remove
              </button>
            </li>
          ))}
        </ul>
      )}
    </NoticeSheet>
  );
}

// Title and text, both needed; the API checks the same (check_notice)
function NoticeForm({
  idPrefix,
  autoFocus,
  bodyLabel,
  bodyMax,
  lines,
  hint,
  submitLabel,
  save,
  onSaved,
  onCancel,
}) {
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const { loading, message, run } = useSubmit();
  const titleError = title.trim() ? '' : 'Write a title.';
  const bodyError = body.trim() ? '' : 'Write what it says.';
  const bodyId = `${idPrefix}-body`;
  const bodyField = useFieldError({
    error: bodyError,
    errorId: `${bodyId}-error`,
    onChange: (e) => setBody(e.target.value),
  });

  function submit(event) {
    event.preventDefault();
    run(async () => onSaved(await save({ title, body })));
  }

  return (
    <form className="notice-form" onSubmit={submit}>
      <Field
        id={`${idPrefix}-title`}
        label="Title"
        // What's new: it shows after New is tapped, so the cursor goes in, ready to type
        autoFocus={autoFocus}
        error={titleError}
        maxLength={80}
        value={title}
        onChange={(e) => setTitle(e.target.value)}
      />
      <div className="field">
        <label htmlFor={bodyId}>{bodyLabel}</label>
        {lines ? (
          <textarea id={bodyId} rows={4} maxLength={bodyMax} value={body} {...bodyField.props} />
        ) : (
          <input id={bodyId} maxLength={bodyMax} value={body} {...bodyField.props} />
        )}
        <FieldError id={`${bodyId}-error`} shown={bodyField.shown}>
          {bodyError}
        </FieldError>
      </div>
      {hint && <p className="hint">{hint}</p>}
      <ErrorMsg>{message}</ErrorMsg>
      <div className="sheet-actions">
        <button className="pill-btn" type="button" onClick={onCancel} disabled={loading}>
          Cancel
        </button>
        <button className="pill-btn filled" type="submit" disabled={loading}>
          {loading ? 'Saving…' : submitLabel}
        </button>
      </div>
    </form>
  );
}

// "16 Dec", as Admin's Members table shows dates
const posted = (iso) =>
  new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
