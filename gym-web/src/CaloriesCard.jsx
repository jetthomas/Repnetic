import { Meter, RingSummary } from './CaloriesScreen';
import targets from './targets';
import { MACROS, MEALS, total } from './meals';

// Today's calories at a glance; the Calories page has the detail. HomeScreen loads profile and
// entries, which LastEntryCard shares. profile: undefined = loading; null = nothing saved yet
export default function CaloriesCard({ profile, entries, onOpen }) {
  if (profile === undefined || !entries) return null;

  const target = profile && targets(profile);
  if (!target) {
    return (
      <section className="card" aria-labelledby="calories-title">
        <h2 id="calories-title" className="eyebrow">
          Calories
        </h2>
        <p className="hint">Set a goal to see how much is left to eat each day.</p>
        <div className="card-actions">
          <button className="pill-btn filled" type="button" onClick={onOpen}>
            Set up calories
          </button>
        </div>
      </section>
    );
  }

  const eaten = total(entries, 'kcal');

  return (
    <section className="card" aria-labelledby="calories-title">
      <h2 id="calories-title" className="eyebrow">
        Calories
      </h2>
      <RingSummary eaten={eaten} goal={target.kcal} />
      <ul className="list card-rows">
        {MEALS.map(([meal, label]) => {
          const kcal = total(
            entries.filter((e) => e.meal === meal),
            'kcal',
          );
          return (
            <li key={meal}>
              {label}
              <span className="row-sub">{kcal.toLocaleString()} kcal</span>
            </li>
          );
        })}
      </ul>
      <dl className="macro-tiles">
        {MACROS.map(([label, field]) => (
          <div key={field}>
            <dt>{label}</dt>
            <dd>
              <strong>{Math.round(total(entries, field))}</strong>
              <span>/ {target[field]} g</span>
            </dd>
            <Meter value={total(entries, field)} max={target[field]} />
          </div>
        ))}
      </dl>
      <button className="outline-btn wide" type="button" onClick={onOpen}>
        + Log a meal
      </button>
    </section>
  );
}

// The last food logged today, under every other card on the dashboard; only with a calorie goal,
// like the Calories card's figures
export function LastEntryCard({ profile, entries, onOpen }) {
  if (!profile || !entries || !targets(profile)) return null;
  // The newest entry has the highest id
  const last = entries.reduce((a, e) => (!a || e.id > a.id ? e : a), null);
  if (!last) return null;

  return (
    <section className="card last-entry" aria-labelledby="last-entry-title">
      <div>
        <h2 id="last-entry-title" className="eyebrow">
          Last entry · {Object.fromEntries(MEALS)[last.meal]}
        </h2>
        <p>
          <strong>{last.name}</strong> <span className="row-sub">· {last.kcal} kcal</span>
        </p>
      </div>
      <button className="link-btn" type="button" onClick={onOpen}>
        View daily log <span aria-hidden="true">→</span>
      </button>
    </section>
  );
}
