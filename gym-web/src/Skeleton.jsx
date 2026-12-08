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
