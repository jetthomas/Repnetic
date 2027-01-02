import { useId, useState } from 'react';
import { getMuscles } from './api';
import { Meter } from './CaloriesScreen';
import { MUSCLES, WEEKLY_TARGET, muscleName, shade, weeklySets } from './muscles';
import ErrorMsg from './ErrorMsg';
import useLoad from './useLoad';
import { t } from './text';

// One half of each figure (x <= 100), as polygons per muscle; Figure draws each one again mirrored at x = 200 - x
// prettier-ignore
const BACK = {
  neck: [[[93, 42], [100, 44], [100, 52], [91, 52]]],
  traps: [[[100, 46], [92, 52], [73, 60], [85, 68], [100, 90]]],
  shoulders: [[[72, 60], [61, 61], [53, 70], [54, 87], [64, 80], [71, 68]]],
  'middle back': [[[73, 62], [85, 68], [100, 90], [100, 100], [88, 98], [70, 88], [66, 74]]],
  lats: [[[66, 77], [70, 89], [88, 100], [88, 118], [80, 131], [72, 123], [66, 101]]],
  'lower back': [[[90, 103], [100, 103], [100, 134], [90, 136], [88, 118]]],
  triceps: [[[55, 89], [64, 82], [67, 92], [65, 115], [57, 121], [51, 108]]],
  forearms: [[[51, 123], [58, 122], [63, 128], [57, 158], [51, 170], [45, 168], [43, 148]]],
  glutes: [[[74, 135], [90, 137], [100, 139], [100, 166], [88, 172], [74, 168], [68, 152]]],
  hamstrings: [
    [[70, 173], [82, 175], [80, 231], [74, 227], [68, 200]],
    [[82, 175], [96, 173], [94, 200], [90, 227], [82, 234], [80, 231]],
  ],
  calves: [
    [[72, 243], [81, 240], [80, 274], [74, 268], [70, 255]],
    [[81, 240], [88, 244], [88, 262], [82, 280], [80, 274]],
  ],
};

// Head, hands, knees and feet: never shaded
// prettier-ignore
const BODY = [
  [[100, 6], [89, 10], [85, 24], [89, 37], [96, 43], [100, 44]],
  [[45, 170], [51, 172], [50, 188], [43, 185], [41, 176]],
  [[71, 227], [77, 231], [83, 236], [82, 240], [71, 242]],
  [[74, 284], [82, 286], [86, 300], [84, 306], [70, 306]],
];

// prettier-ignore
const FRONT = {
  neck: [[[92, 42], [100, 48], [100, 58], [88, 55]]],
  traps: [[[88, 50], [89, 57], [72, 61], [78, 55]]],
  shoulders: [[[72, 60], [61, 61], [53, 70], [54, 87], [62, 80], [68, 68]]],
  chest: [[[99, 61], [75, 62], [68, 70], [70, 87], [84, 94], [99, 92]]],
  biceps: [[[55, 89], [63, 82], [67, 90], [65, 115], [57, 121], [51, 109]]],
  forearms: [[[51, 123], [58, 122], [63, 128], [57, 158], [51, 170], [45, 168], [43, 148]]],
  abdominals: [
    [[87, 96], [99, 95], [99, 110], [86, 111]],
    [[86, 113], [99, 112], [99, 127], [86, 127]],
    [[86, 129], [99, 129], [99, 143], [87, 143]],
    [[87, 145], [99, 145], [99, 166], [92, 160]],
    // the obliques
    [[71, 95], [84, 97], [84, 139], [75, 135], [69, 115]],
  ],
  abductors: [[[66, 140], [74, 137], [75, 146], [69, 176], [64, 160]]],
  quadriceps: [
    [[69, 176], [75, 146], [81, 170], [77, 229], [71, 225], [66, 204]],
    [[81, 170], [75, 146], [86, 152], [92, 176], [90, 220], [83, 234], [77, 229]],
  ],
  adductors: [[[87, 152], [98, 164], [96, 184], [92, 196], [92, 176]]],
  calves: [
    [[71, 244], [79, 241], [80, 276], [75, 282], [69, 262]],
    [[79, 241], [86, 246], [87, 262], [82, 284], [80, 276]],
  ],
};

// A shape and its mirror image, as SVG points strings
const halves = (shape) => [shape, shape.map(([x, y]) => [200 - x, y])].map((h) => h.join(' '));

function Figure({ shapes, shades, sheen, dx, label, hovered, onHover }) {
  return (
    // The colour behind it as the outline is what cuts the body into facets
    <g
      transform={`translate(${dx})`}
      stroke="var(--figure-cut, var(--card))"
      strokeWidth="1.6"
      strokeLinejoin="round"
    >
      {BODY.flatMap(halves).map((points) => (
        <polygon key={points} points={points} fill="var(--border)" />
      ))}
      {Object.entries(shapes).map(([muscle, list]) => {
        const opacity = shades[muscle] ?? 0;
        return (
          // A light outline marks the muscle under the pointer, on both figures
          <g
            key={muscle}
            stroke={muscle === hovered ? 'var(--foreground)' : undefined}
            onMouseEnter={() => onHover?.(muscle)}
            onMouseLeave={() => onHover?.(null)}
          >
            {list.flatMap(halves).map((points) => (
              <g key={points}>
                {/* Plate red, mixed solid into the grey: the more sets, the redder */}
                <polygon
                  className="muscle-heat"
                  points={points}
                  style={{ '--heat': `${opacity * 100}%` }}
                />
                {/* Light from the top left, so each muscle reads as rounded, not flat */}
                <polygon points={points} fill={`url(#${sheen})`} stroke="none" />
              </g>
            ))}
          </g>
        );
      })}
      <text x="100" y="324" textAnchor="middle" className="muscle-figure-label">
        {label}
      </text>
    </g>
  );
}

// Front and back, each muscle filled in as strongly as `shades` says ({ chest: 0.7 }, 0 to 1).
// Here with a pointer to follow; without one on the dashboard (RecapCard.jsx), an empty Progress page and
// the workout share card (WorkoutShareCard.jsx)
export function Body({ shades, hovered, onHover }) {
  // Its own id, so a second body on the page couldn't take the first one's
  const sheen = useId();
  return (
    <svg viewBox="36 0 278 332">
      <defs>
        <linearGradient id={sheen} x1="0" y1="0" x2="0.35" y2="1">
          <stop offset="0" stopColor="#fff" stopOpacity="0.16" />
          <stop offset="0.45" stopColor="#fff" stopOpacity="0.03" />
          <stop offset="1" stopColor="#000" stopOpacity="0.22" />
        </linearGradient>
      </defs>
      <Figure
        shapes={FRONT}
        shades={shades}
        sheen={sheen}
        dx={0}
        label={t('musclemap.front')}
        hovered={hovered}
        onHover={onHover}
      />
      <Figure
        shapes={BACK}
        shades={shades}
        sheen={sheen}
        dx={150}
        label={t('musclemap.back')}
        hovered={hovered}
        onHover={onHover}
      />
    </svg>
  );
}

// The list's place held while the sets load: a row for each muscle (Plus), or for the ten or so that a
// free member's list has, as it leaves out those not trained
function ListWaiting({ free }) {
  return (
    <dl className={free ? 'muscle-list' : 'bar-list'} aria-hidden="true">
      {(free ? MUSCLES.slice(0, 10) : weeklySets([]).map((r) => r.muscle)).map((m) => (
        <div key={m}>
          <dt>
            <span className="skeleton-text">{muscleName(m)}</span>
            {!free && (
              <span className="bar-note">
                <span className="skeleton-text">00 00 00</span>
              </span>
            )}
          </dt>
          {!free && (
            <dd className="target-band">
              <Meter value={0} max={1} />
            </dd>
          )}
          <dd>
            <span className="skeleton-text">00</span>
          </dd>
        </div>
      ))}
    </dl>
  );
}

// Free members can look back 30 days; Plus up to a year (the API enforces the same limit)
const RANGES = [7, 30, 90, 365];

// A front and back body, each muscle shaded by how many sets a week hit it in the chosen number of
// days. Plus: each muscle's sets a week against WEEKLY_TARGET beside it. Free: how many sets it had
export default function MuscleMap({ token, plus }) {
  const [picked, setPicked] = useState(null);
  const days = picked ?? (plus === false ? 30 : 7);
  const [hovered, setHovered] = useState(null); // the muscle under the pointer
  // { days, rows: [{ muscle, sets }] }; undefined = still loading. With its own days, as another
  // period picked shows the last answer until its own arrives
  const { data, error } = useLoad(
    () => getMuscles(token, days).then((rows) => ({ days, rows })),
    [token, days],
    `muscle-map-${days}`,
  );

  if (error) return <ErrorMsg>{t('musclemap.couldntLoadYourProgressCheck')}</ErrorMsg>;
  // Still loading: the bodies drawn unshaded and the list held by grey lines, so nothing moves
  const weekly = weeklySets(data?.rows ?? [], data?.days);
  const aWeek = Object.fromEntries(weekly.map((r) => [r.muscle, r.sets]));
  const counts = Object.fromEntries((data?.rows ?? []).map((r) => [r.muscle, r.sets]));
  const trained = MUSCLES.filter((m) => counts[m] > 0).sort((a, b) => counts[b] - counts[a]);
  const untrained = MUSCLES.filter((m) => !counts[m]);
  const hoveredSets = (plus === false ? counts : aWeek)[hovered] ?? 0;
  const averaged = plus !== false && days > 7;

  return (
    <section className="card hero" aria-labelledby="muscles-title">
      <h2 id="muscles-title" className="card-title">
        {t('musclemap.musclesTrained')}
      </h2>
      <p className="row-sub">
        {averaged
          ? t('musclemap.setsAWeekOnAverage', { days })
          : t('musclemap.setsInTheLastDays', { days })}
        {plus === false
          ? t('musclemap.theRedderTheMuscleThe')
          : t('musclemap.betweenTheDashedLinesTo', {
              low: WEEKLY_TARGET.low,
              high: WEEKLY_TARGET.high,
            })}
      </p>
      <select
        className="role-select"
        aria-label={t('musclemap.daysToShow')}
        disabled={plus === undefined}
        value={days}
        onChange={(e) => setPicked(Number(e.target.value))}
      >
        {RANGES.filter((d) => plus !== false || d <= 30).map((d) => (
          <option key={d} value={d}>
            {t('musclemap.lastDays', { days: d })}
          </option>
        ))}
      </select>
      <div className="muscle-map">
        {/* The figure is a picture; the list beside it carries the same numbers as text */}
        <div className="muscle-figure" aria-hidden="true">
          <Body
            shades={Object.fromEntries(MUSCLES.map((m) => [m, shade(aWeek[m] ?? 0)]))}
            hovered={hovered}
            onHover={setHovered}
          />
          <p className="muscle-hover">
            {hovered ? (
              <>
                <strong>{muscleName(hovered)}</strong>{' '}
                {hoveredSets
                  ? t(averaged ? 'musclemap.setsAWeek' : 'musclemap.sets', { n: hoveredSets })
                  : t('musclemap.notTrained2')}
              </>
            ) : matchMedia('(hover: hover)').matches ? (
              t('musclemap.pointAtAMuscleTo')
            ) : (
              t('musclemap.tapAMuscleToSee')
            )}
          </p>
        </div>
        {!data ? (
          <ListWaiting free={plus === false} />
        ) : plus === false ? (
          <div>
            {trained.length === 0 && (
              <p className="hint">{t('musclemap.nothingLoggedInTheLast', { days })}</p>
            )}
            <dl className="muscle-list">
              {trained.map((m) => (
                <div key={m}>
                  <dt>{muscleName(m)}</dt>
                  <dd>{counts[m]}</dd>
                </div>
              ))}
            </dl>
            {untrained.length > 0 && trained.length > 0 && (
              <p className="hint">
                {t('musclemap.notTrained3', { list: untrained.map(muscleName).join(', ') })}
              </p>
            )}
          </div>
        ) : (
          <dl className="bar-list">
            {weekly.map((r) => (
              <div key={r.muscle}>
                <dt>
                  {muscleName(r.muscle)}
                  {/* Green on target, red over it */}
                  <span
                    className={`bar-note${r.sets > WEEKLY_TARGET.high ? ' over' : r.sets >= WEEKLY_TARGET.low ? ' on' : ''}`}
                  >
                    {r.note}
                  </span>
                </dt>
                {/* The bar runs to a quarter past the target, so between the dashed lines is 10 to 20 */}
                <dd className="target-band">
                  <Meter value={r.sets} max={WEEKLY_TARGET.high * 1.25} />
                </dd>
                <dd>{r.sets}</dd>
              </div>
            ))}
          </dl>
        )}
      </div>
    </section>
  );
}
