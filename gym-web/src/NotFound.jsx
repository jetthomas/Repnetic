// Shown at any address the app doesn't have: a lifter stuck at the bottom of a squat, the bar
// bending and wobbling. The drawing is decoration; the words say what happened
export default function NotFound() {
  return (
    <article className="card policy not-found">
      <svg className="failed-rep" viewBox="0 0 200 136" aria-hidden="true">
        <path className="floor" d="M12 130H188" />
        {/* Stuck at the bottom: thighs flat, knees shaking */}
        <path d="M100 100 72 104 74 128H64M100 100 128 104 126 128H136" />
        <path
          className="strain"
          d="M61 101Q58 107 61 113M55 99Q51 107 55 115M139 101Q142 107 139 113M145 99Q149 107 145 115"
        />
        <path d="M100 52V100" />
        <g className="bar">
          {/* Arms first, so the bar sits over the hands */}
          <path d="M70 59 78 80 90 62H110L122 80 130 59" />
          {/* Sagging at the ends: too heavy */}
          <path d="M14 66Q100 50 186 66" />
          <rect x="23" y="44" width="10" height="40" rx="2" transform="rotate(-10.5 28 64)" />
          <rect x="36.5" y="47" width="7" height="30" rx="2" transform="rotate(-10.5 40 62)" />
          <rect x="167" y="44" width="10" height="40" rx="2" transform="rotate(10.5 172 64)" />
          <rect x="156.5" y="47" width="7" height="30" rx="2" transform="rotate(10.5 160 62)" />
        </g>
        <circle cx="100" cy="42" r="10" />
        {/* Eyes squeezed shut, teeth gritted */}
        <path className="face" d="M93 39 97 41 93 43M107 39 103 41 107 43M95 47.5H105" />
        <path className="drop" d="M84 30Q80 36 84 38Q88 36 84 30Z" />
        <path className="drop" d="M117 26Q113 32 117 34Q121 32 117 26Z" />
      </svg>
      <p>
        <strong>Failed rep.</strong> This page didn&apos;t go up.
      </p>
      <p>
        There&apos;s nothing at this address. Check it for typos, or rack it and head back to
        BarMetric.
      </p>
    </article>
  );
}
