import { getDbHealth, timeApi } from './api';
import Fold from './Fold';
import Skeleton from './Skeleton';
import useLoad from './useLoad';
import { LOCALE, t } from './text';
import rich from './rich';

// Members' visits and load times: Cloudflare Web Analytics, turned on for barmetric.app there
const CLOUDFLARE = 'https://dash.cloudflare.com/?to=/:account/web-analytics';

const ms = (n) =>
  n < 1 ? t('adminHealth.under1Ms') : t('adminHealth.ms', { amount: Math.round(n) });
const mb = (n) => t('adminHealth.mb', { number: n.toLocaleString(LOCALE) });

// One part: Up with how it answered, or Down with why
function Check({ name, up, lines }) {
  return (
    <li className="row">
      <span className="row-text">
        {name}
        {lines.map((line) => (
          <span key={line} className="row-sub">
            {line}
          </span>
        ))}
      </span>
      <span className={`badge ${up ? 'success' : 'danger'}`}>
        {up ? t('adminHealth.up') : t('adminHealth.down')}
      </span>
    </li>
  );
}

// Overview's Status card: whether the API and database answer and how fast, checked as it opens.
// `phone`: in a fold that says All up while closed
export default function AdminHealth({ token, phone }) {
  // No name, so nothing is kept: figures from an earlier visit say nothing about now. allSettled,
  // so the API's answer still shows when the database is down
  const { data, reload } = useLoad(
    () =>
      Promise.allSettled([timeApi(), getDbHealth(token)]).then(([api, db]) => ({
        api,
        db,
        at: new Date(),
      })),
    [token],
  );
  const apiUp = data?.api.status === 'fulfilled';
  const db = data?.db.value;

  const checkedAt = data && (
    <p className="row-sub" role="status">
      {t('adminHealth.checkedAt', {
        at: data.at.toLocaleTimeString(LOCALE, {
          hour: 'numeric',
          minute: '2-digit',
          second: '2-digit',
        }),
      })}
    </p>
  );
  const again = (
    <button className="outline-btn" type="button" onClick={reload}>
      {t('adminHealth.checkAgain')}
    </button>
  );
  const checks = data && (
    <ul className="list">
      <Check
        name="API"
        up={apiUp}
        lines={[
          apiUp
            ? t('adminHealth.answeredInFromThisDevice', { ms: ms(data.api.value) })
            : data.api.reason.message,
        ]}
      />
      <Check
        name="Database"
        up={db != null}
        lines={
          db
            ? [
                t('adminHealth.answersAQueryIn', { ms: ms(db.queryMs) }),
                db.maxMb
                  ? t('adminHealth.usedOf', { used: mb(db.usedMb), max: mb(db.maxMb) })
                  : t('adminHealth.used', { mb: mb(db.usedMb) }),
              ]
            : [apiUp ? data.db.reason.message : t('adminHealth.cantBeCheckedWhileThe')]
        }
      />
      <li className="row">
        <span className="row-text">
          {rich('adminHealth.websiteMembersVisitsAndLoad', [<span className="row-sub" />])}
        </span>
        <a className="outline-btn" href={CLOUDFLARE} target="_blank" rel="noreferrer">
          {t('adminHealth.openCloudflare')}
        </a>
      </li>
    </ul>
  );

  if (phone) {
    const ok = data && apiUp && db != null;
    return (
      <Fold
        name="admin-status"
        title={t('adminHealth.status')}
        note={
          data && (
            <span className={`fold-note ${ok ? 'good' : 'bad'}`}>
              {ok ? t('adminHealth.allUp') : t('adminHealth.somethingIsDown')}
            </span>
          )
        }
      >
        {!data && <Skeleton lines={3} />}
        {data && checks}
        {data && (
          <div className="fold-foot">
            {checkedAt}
            {again}
          </div>
        )}
      </Fold>
    );
  }

  return (
    <section className="card admin-status" aria-labelledby="status-title">
      <div className="section-head split-head">
        <div>
          <h2 id="status-title" className="card-title">
            {t('adminHealth.status')}
          </h2>
          {data && checkedAt}
        </div>
        {data && again}
      </div>
      {!data && <Skeleton lines={3} />}
      {data && checks}
    </section>
  );
}
