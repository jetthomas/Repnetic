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
import FieldMark from './FieldMark';
import Skeleton from './Skeleton';
import useFieldError from './useFieldError';
import useLoad from './useLoad';
import useModal, { closeOnBackdrop } from './useModal';
import useSubmit from './useSubmit';
import { dayMonth } from './week';
import { t } from './text';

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
    </button>
  );
  const close = () => setOpen(null);
  return (
    <>
      {card(
        'announcement',
        t('adminNotices.whatsNew'),
        announcement.data !== undefined &&
          (announcement.data ? t('adminNotices.live') : t('adminNotices.noneLive')),
      )}
      {card(
        'upcoming',
        t('adminNotices.whatsComingUp'),
        count !== undefined &&
          (count ? t('adminNotices.items', { n: count }) : t('adminNotices.noneYet')),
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
              {t('adminNotices.done')}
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
      setNote(t('adminNotices.takenDownMembersWhoHadnt'));
    });
  }

  return (
    <NoticeSheet
      id="announcement-sheet-title"
      title={t('adminNotices.whatsNew')}
      sub={t('adminNotices.everyMemberSeesItOnce')}
      addLabel={t('adminNotices.new')}
      // Only once the live one is in, so the form can say it replaces it
      onAdd={!making && live !== undefined && (() => setMaking(true))}
      done={!making}
      onClose={onClose}
    >
      {making ? (
        <NoticeForm
          idPrefix="announcement"
          autoFocus
          bodyLabel={t('adminNotices.message')}
          bodyMax={500}
          lines
          submitLabel={t('adminNotices.post')}
          hint={live && t('adminNotices.thisReplacesTheOneThats')}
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
              {note || t('adminNotices.nothingLivePostOneWhen')}
            </p>
          )}
          {live && (
            <ul className="list notice-list">
              <li className="row static">
                <span className="row-text">
                  <span className="notice-title">
                    {live.title}
                    <span className="badge success">{t('adminNotices.live')}</span>
                  </span>
                  <span className="row-sub notice-body">{live.body}</span>
                  <span className="row-sub">
                    {t('adminNotices.posted', { date: dayMonth(live.postedAt) })}
                  </span>
                </span>
                <button
                  className="pill-btn danger"
                  type="button"
                  disabled={end.loading}
                  onClick={() => setConfirming(true)}
                >
                  {t('adminNotices.takeDown')}
                </button>
              </li>
            </ul>
          )}
        </>
      )}
      {confirming && (
        <ConfirmDialog
          title={t('adminNotices.takeItDown')}
          body={t('adminNotices.membersWhoHaventSeenIt')}
          confirmLabel={t('adminNotices.takeDown')}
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
      title={t('adminNotices.whatsComingUp')}
      sub={t('adminNotices.membersSeeThisListIn')}
      addLabel={t('adminNotices.add')}
      onAdd={!making && items !== undefined && (() => setMaking(true))}
      done={!making}
      onClose={onClose}
    >
      {making && (
        <NoticeForm
          idPrefix="upcoming"
          bodyLabel={t('adminNotices.oneLineAboutIt')}
          bodyMax={200}
          submitLabel={t('adminNotices.add')}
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
        <p className="row-sub notice-list">{t('adminNotices.nothingListedMembersSeeNothing')}</p>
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
                aria-label={t('adminNotices.remove2', { title: i.title })}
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
                {t('adminNotices.remove')}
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
  const titleError = title.trim() ? '' : t('adminNotices.writeATitle');
  const bodyError = body.trim() ? '' : t('adminNotices.writeWhatItSays');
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
        label={t('adminNotices.title')}
        // Only What's new asks for it: tapping New shows the form, so the cursor goes in, ready to type
        autoFocus={autoFocus}
        error={titleError}
        maxLength={80}
        value={title}
        onChange={(e) => setTitle(e.target.value)}
      />
      <div className="field">
        <label htmlFor={bodyId}>
          {bodyLabel}
          <FieldMark error={bodyError} shown={bodyField.shown} blank={!body} />
        </label>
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
          {t('adminNotices.cancel')}
        </button>
        <button className="pill-btn filled" type="submit" disabled={loading}>
          {loading ? t('adminNotices.saving') : submitLabel}
        </button>
      </div>
    </form>
  );
}
