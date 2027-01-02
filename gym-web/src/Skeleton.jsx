import { t } from './text';

// Grey shapes where content is on its way, in place of "Loading…" text: `lines` bars, or `cards`
// panels of them. Screen readers still hear "Loading…"
export default function Skeleton({ lines = 3, cards = 0 }) {
  const bars = Array.from({ length: lines }, (_, i) => <span className="skeleton-bar" key={i} />);
  return (
    <div className="skeleton" role="status">
      <div className="visually-hidden">{t('skeleton.loading')}</div>
      {cards
        ? Array.from({ length: cards }, (_, i) => (
            <div className="card" key={i}>
              {bars}
            </div>
          ))
        : bars}
    </div>
  );
}

// The rows of the Progress page's lifts and records: a name, a line under it, and a number
export function SkeletonLifts() {
  return (
    <ul className="lift-rows" aria-hidden="true">
      {[0, 1, 2].map((i) => (
        <li key={i}>
          <button type="button" disabled>
            <span>
              <span className="skeleton-text">{t('skeleton.aNameHere')}</span>
              <span className="row-sub">
                <span className="skeleton-text">00 000 00</span>
              </span>
            </span>
            <strong>
              <span className="skeleton-text">000 00</span>
            </strong>
          </button>
        </li>
      ))}
    </ul>
  );
}

// Rows on their way, shaped like a list's: a name and a line under it on grey, and `end` (a button
// standing in for the real one's) so each row is as tall as a real one. `long`: the line's a list, which
// wraps on a phone
export function SkeletonRows({ rows = 3, end = null, long }) {
  return Array.from({ length: rows }, (_, i) => (
    <div className="row static" key={i} aria-hidden="true">
      <span className="row-text">
        <span className="skeleton-text">{t('skeleton.aNameHere')}</span>
        <span className="row-sub">
          <span className="skeleton-text">
            {Array(long ? 4 : 1)
              .fill(t('skeleton.aLineAboutItOn'))
              .join(' ')}
          </span>
        </span>
      </span>
      {end}
    </div>
  ));
}
