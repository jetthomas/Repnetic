import { getMuscles } from './api';
import { Meter } from './CaloriesScreen';
import Skeleton from './Skeleton';
import useLoad from './useLoad';

// Sets per muscle over the last 30 days, most trained first; the Progress page has the body map
export default function MuscleCard({ token }) {
  const {
    data: rows,
    error,
    reload,
  } = useLoad(
    () =>
      getMuscles(token, 30).then((list) =>
        list.filter((r) => r.sets > 0).sort((a, b) => b.sets - a.sets),
      ),
    [token],
    'muscle-card',
  );

  if (error) {
    return (
      <section className="card" aria-labelledby="muscles-card-title">
        <h2 id="muscles-card-title" className="section-title">
          Muscles, last 30 days
        </h2>
        <p className="hint">Your muscles couldn't load.</p>
        <div className="card-actions">
          <button className="outline-btn" type="button" onClick={reload}>
            Try again
          </button>
        </div>
      </section>
    );
  }
  // Its place held, so History below doesn't jump down when it arrives
  if (!rows) return <Skeleton cards={1} />;
  const most = rows[0]?.sets;

  return (
    <section className="card" aria-labelledby="muscles-card-title">
      <h2 id="muscles-card-title" className="section-title">
        Muscles, last 30 days
      </h2>
      {rows.length === 0 && <p className="hint">Nothing logged in the last 30 days.</p>}
      {rows.length > 0 && (
        <dl className="bar-list">
          {rows.map((r) => (
            <div key={r.muscle}>
              <dt>{r.muscle}</dt>
              {/* Plate red, paler the fewer the sets: solid, not see-through, so it's one clear colour */}
              <dd
                style={{
                  '--macro': `color-mix(in oklab, var(--plate-red) ${Math.round(55 + (45 * r.sets) / most)}%, var(--muted))`,
                }}
              >
                <Meter value={r.sets} max={most} />
              </dd>
              <dd>{r.sets}</dd>
            </div>
          ))}
        </dl>
      )}
    </section>
  );
}
