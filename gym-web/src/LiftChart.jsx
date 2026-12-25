// The chart's top and bottom are at least this far apart (kg, lb or reps), so 1 kg up and down looks small
const MIN_RANGE = 10;

// A lift's line, its best marked in red. `points`: [{ i, value }], `i` being its place from 0 to
// `length` - 1. `onPick` gets the `i` tapped or under the mouse, or null; `at` is the point picked.
// Drawn 100 by 100 and stretched to the card, so its lines and dots keep their thickness (index.css).
// A dot is a line of no length with round ends, which stays round when stretched
export default function LiftChart({ points, length, at, onPick }) {
  const best = Math.max(...points.map((p) => p.value));
  const low = Math.min(best - MIN_RANGE, ...points.map((p) => p.value));
  const x = (i) => 2 + (i * 96) / (length - 1);
  const y = (value) => 6 + ((best - value) * 88) / (best - low);
  const dot = (p) => `M${x(p.i)} ${y(p.value)}h0.01`;
  // The point nearest to a tap or the mouse
  const nearest = (e) => {
    const box = e.currentTarget.getBoundingClientRect();
    const px = ((e.clientX - box.left) / box.width) * 100;
    return points.reduce((a, b) => (Math.abs(x(b.i) - px) < Math.abs(x(a.i) - px) ? b : a)).i;
  };
  const mouse = (e) => e.pointerType === 'mouse';
  return (
    <svg
      className="lift-chart"
      viewBox="0 0 100 100"
      preserveAspectRatio="none"
      aria-hidden="true"
      {...(onPick && {
        onPointerMove: (e) => mouse(e) && onPick(nearest(e)),
        onPointerLeave: (e) => mouse(e) && onPick(null),
        // A second tap on the same one puts it back. Scrolling past ends in a cancel, not an up
        onPointerUp: (e) => {
          if (mouse(e)) return;
          const i = nearest(e);
          onPick(i === at?.i ? null : i);
        },
      })}
    >
      <path className="lift-grid" d="M0 6H100M0 94H100" />
      <path
        className="lift-line"
        d={`M${points.map((p) => `${x(p.i)} ${y(p.value)}`).join('L')}`}
      />
      <Dot d={dot(points.find((p) => p.value === best))} className="best" />
      {at && <Dot d={dot(at)} />}
    </svg>
  );
}

// With a ring of the card's colour, so it stands clear of the line
const Dot = ({ d, className = '' }) => (
  <>
    <path className="lift-ring" d={d} />
    <path className={`lift-dot ${className}`} d={d} />
  </>
);
