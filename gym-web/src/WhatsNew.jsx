import { getUpcoming } from './api';
import ErrorMsg from './ErrorMsg';
import Skeleton from './Skeleton';
import useLoad from './useLoad';
import useModal, { closeOnBackdrop } from './useModal';
import { t } from './text';

// What's new: the announcement an admin posted (Admin > Overview, notices.rs), over whatever page the
// app opens on. However it closes (Got it, a tap outside, Escape, a swipe down) counts as seen
export default function WhatsNew({ notice, onClose }) {
  const ref = useModal();
  return (
    <dialog
      ref={ref}
      className="sheet"
      aria-labelledby="whats-new-title"
      closedby="any"
      onCancel={onClose}
      onClick={closeOnBackdrop(onClose)}
    >
      <p className="eyebrow">{t('whatsNew.whatsNew')}</p>
      <h2 id="whats-new-title">{notice.title}</h2>
      <p className="notice-body">{notice.body}</p>
      <div className="sheet-actions">
        <button className="pill-btn filled" type="button" onClick={onClose}>
          {t('whatsNew.gotIt')}
        </button>
      </div>
    </dialog>
  );
}

// Account > Help > What's coming up: the list admins keep on Admin > Overview
export function ComingUp({ token, onClose }) {
  const ref = useModal();
  const { data: items, error } = useLoad(() => getUpcoming(token), [token], 'upcoming');
  return (
    <dialog
      ref={ref}
      className="card-sheet"
      aria-labelledby="coming-up-title"
      closedby="any"
      onCancel={onClose}
      onClick={closeOnBackdrop(onClose)}
    >
      <section className="card hero">
        <h2 id="coming-up-title" className="card-title">
          {t('whatsNew.whatsComingUp')}
        </h2>
        <p className="row-sub">{t('whatsNew.whatWereWorkingOnNext')}</p>
        <ErrorMsg>{error}</ErrorMsg>
        {items === undefined && !error && <Skeleton lines={3} />}
        {items?.length === 0 && (
          <p className="row-sub notice-list">{t('whatsNew.nothingAnnouncedYet')}</p>
        )}
        {items?.length > 0 && (
          <ul className="list notice-list">
            {items.map((i) => (
              <li key={i.id} className="row static">
                <span className="row-text">
                  <span className="notice-title">{i.title}</span>
                  <span className="row-sub">{i.body}</span>
                </span>
              </li>
            ))}
          </ul>
        )}
        <div className="sheet-actions">
          <button className="pill-btn filled" type="button" onClick={onClose}>
            {t('whatsNew.done')}
          </button>
        </div>
      </section>
    </dialog>
  );
}
