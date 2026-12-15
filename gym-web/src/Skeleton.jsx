// Grey shapes where content is on its way, in place of "Loading…" text: `lines` bars, or `cards`
// panels of them. Screen readers still hear "Loading…"
export default function Skeleton({ lines = 3, cards = 0 }) {
  const bars = Array.from({ length: lines }, (_, i) => <span className="skeleton-bar" key={i} />);
  return (
    <div className="skeleton" role="status">
      <div className="visually-hidden">Loading…</div>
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

// Rows on their way, shaped like a list's: a name and a line under it on grey, and `end` (a button
// standing in for the real one's) so each row is as tall as a real one
export function SkeletonRows({ rows = 3, end = null }) {
  return Array.from({ length: rows }, (_, i) => (
    <div className="row static" key={i} aria-hidden="true">
      <span className="row-text">
        <span className="skeleton-text">A name here</span>
        <span className="row-sub">
          <span className="skeleton-text">A line about it, on its way</span>
        </span>
      </span>
      {end}
    </div>
  ));
}
