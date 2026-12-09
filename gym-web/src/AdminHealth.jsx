import { getDbHealth, timeApi } from './api';
import Skeleton from './Skeleton';
import useLoad from './useLoad';

// Members' visits and load times: Cloudflare Web Analytics, turned on for barmetric.app there
const CLOUDFLARE = 'https://dash.cloudflare.com/?to=/:account/web-analytics';

const ms = (n) => (n < 1 ? 'under 1 ms' : `${Math.round(n)} ms`);
const mb = (n) => `${n.toLocaleString()} MB`;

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
      <span className={`badge ${up ? 'success' : 'danger'}`}>{up ? 'Up' : 'Down'}</span>
    </li>
  );
}

// Overview's Status card: whether the API and database answer and how fast, checked as it opens
export default function AdminHealth({ token }) {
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

  return (
    <section className="card admin-status" aria-labelledby="status-title">
      <div className="section-head split-head">
        <div>
          <h2 id="status-title" className="card-title">
            Status
          </h2>
          {data && (
            <p className="row-sub" role="status">
              Checked at{' '}
              {data.at.toLocaleTimeString(undefined, {
                hour: 'numeric',
                minute: '2-digit',
                second: '2-digit',
              })}
            </p>
          )}
        </div>
        {data && (
          <button className="outline-btn" type="button" onClick={reload}>
            Check again
          </button>
        )}
      </div>
      {!data && <Skeleton lines={3} />}
      {data && (
        <ul className="list">
          <Check
            name="API"
            up={apiUp}
            lines={[
              apiUp
                ? `Answered in ${ms(data.api.value)}, from this device`
                : data.api.reason.message,
            ]}
          />
          <Check
            name="Database"
            up={db != null}
            lines={
              db
                ? [
                    `Answers a query in ${ms(db.queryMs)}`,
                    db.maxMb ? `${mb(db.usedMb)} used of ${mb(db.maxMb)}` : `${mb(db.usedMb)} used`,
                  ]
                : [apiUp ? data.db.reason.message : "Can't be checked while the API is down"]
            }
          />
          <li className="row">
            <span className="row-text">
              Website
              <span className="row-sub">Members&apos; visits and load times</span>
            </span>
            <a className="outline-btn" href={CLOUDFLARE} target="_blank" rel="noreferrer">
              Open Cloudflare
            </a>
          </li>
        </ul>
      )}
    </section>
  );
}
