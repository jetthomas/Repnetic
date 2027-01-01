import targets, { STAND_IN } from './targets';
import { MACROS, mealLabel, mealNow, total } from './meals';
import { LOCALE, t } from './text';

// Today's calories at a glance; the Calories page has the detail. HomeScreen loads profile and
// entries. profile: undefined = loading; null = nothing saved yet. `onLog(meal)` opens the food
// sheet here; `onOpen` goes to the Calories page. `unset`: there was no target last time (pageShape.js)
export default function CaloriesCard({ profile, entries, unset, error, onRetry, onOpen, onLog }) {
  if (error) {
    return (
      <section className="card" aria-labelledby="calories-title">
        <h2 id="calories-title" className="section-title">
          {t('caloriesCard.calories')}
        </h2>
        <p className="hint">{t('caloriesCard.todaysCaloriesCouldntLoad')}</p>
        <div className="card-actions">
          <button className="outline-btn" type="button" onClick={onRetry}>
            {t('caloriesCard.tryAgain')}
          </button>
        </div>
      </section>
    );
  }
  // Its place held while it loads, so the cards below don't jump down when it arrives
  const target = profile === undefined ? !unset && STAND_IN : profile && targets(profile);
  if (!target) {
    return (
      <section className="card" aria-labelledby="calories-title">
        <h2 id="calories-title" className="section-title">
          {t('caloriesCard.calories')}
        </h2>
        <p className="hint">{t('caloriesCard.setAGoalToSee')}</p>
        <div className="card-actions">
          <button className="outline-btn" type="button" onClick={onOpen}>
            {t('caloriesCard.setUpCalories')}
          </button>
        </div>
      </section>
    );
  }

  const meal = mealNow();

  return (
    <section className="card" aria-labelledby="calories-title">
      <h2 id="calories-title" className="section-title">
        {t('caloriesCard.calories')}
      </h2>
      <KcalRings
        entries={entries ?? []}
        target={target}
        waiting={profile === undefined || !entries}
      />
      <button className="outline-btn wide" type="button" onClick={() => onLog(meal)}>
        {t('caloriesCard.addFoodTo', { meal: mealLabel(meal) })}
      </button>
    </section>
  );
}

// What's left of the day's calories and how much of each macro is eaten, beside a ring per macro. With
// no `target` (a PT's client whose estimate is private to them) it's what they ate, and no rings.
// `waiting`: still loading, so its numbers are on grey
export function KcalRings({ entries, target, waiting }) {
  const eaten = total(entries, 'kcal');
  return (
    <div className={waiting ? 'kcal-rings waiting' : 'kcal-rings'} aria-hidden={waiting}>
      {target && <MacroRings entries={entries} target={target} />}
      <div>
        <p className="kcal-left">
          <strong>{Math.abs(target ? target.kcal - eaten : eaten).toLocaleString(LOCALE)}</strong>{' '}
          {!target
            ? t('caloriesCard.kcalEaten')
            : eaten > target.kcal
              ? t('caloriesCard.kcalOver')
              : t('caloriesCard.kcalLeft')}
        </p>
        <dl className="macro-legend">
          {MACROS.map(([label, field]) => (
            <div key={field}>
              <dt>{label}</dt>
              <dd>
                {Math.round(total(entries, field))}{' '}
                <span>{target ? t('caloriesCard.ofG', { goal: target[field] }) : 'g'}</span>
              </dd>
            </div>
          ))}
        </dl>
      </div>
    </div>
  );
}

// Protein outside, carbs, fat inside: each ring fills clockwise from the top with the share of its
// goal eaten, stopping full
function MacroRings({ entries, target }) {
  return (
    <svg className="macro-rings" viewBox="0 0 124 124" aria-hidden="true">
      {MACROS.map(([, field], i) => {
        const r = 56.5 - i * 12;
        const v = Math.min(1, total(entries, field) / target[field]);
        return (
          <g key={field}>
            <circle className="macro-ring-track" cx="62" cy="62" r={r} />
            {/* Left out at 0, where its round end would still draw a dot */}
            {v > 0 && (
              <circle
                className="macro-ring-fill"
                cx="62"
                cy="62"
                r={r}
                pathLength="100"
                strokeDasharray={`${v * 100} 100`}
              />
            )}
          </g>
        );
      })}
    </svg>
  );
}
