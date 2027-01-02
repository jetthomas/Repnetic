import { useState } from 'react';
import { Meter } from './CaloriesScreen';
import { Check } from './icons';
import { WEEKS, goodWeeks, patterns, thisWeek } from './insights';
import LoadFailed from './LoadFailed';
import PlusLock from './PlusLock';
import Skeleton from './Skeleton';
import { weightUnit } from './units';
import { t } from './text';

// Food next to strength, on the Progress page (insights.js). It counts the weeks up to enough, then
// shows the patterns. Plus: ProgressPage.jsx leaves it out for free members, and the server leaves the
// patterns out. `insights`: its useLoad, shared with Your lifts (ProgressPage.jsx)
export default function InsightsCard({ token, insights: { data, error, reload } }) {
  return (
    <section className="card working" aria-labelledby="working-title">
      <h2 id="working-title" className="card-title">
        {t('insightsCard.whatsWorking')}
      </h2>
      {data ? (
        <Weeks data={data} token={token} />
      ) : error ? (
        <LoadFailed what={t('insightsCard.whatsWorking2')} onRetry={reload} />
      ) : (
        <>
          <p className="row-sub explain" aria-hidden="true">
            <span className="skeleton-text">
              {t('insightsCard.logFoodOn4Or', { weeks: WEEKS })}
            </span>
          </p>
          <Skeleton lines={4} />
        </>
      )}
    </section>
  );
}

function Weeks({ data, token }) {
  const [all, setAll] = useState(false);
  const good = goodWeeks(data.weeks);
  if (good < WEEKS)
    return (
      <>
        <p className="row-sub explain">{t('insightsCard.logFoodOn4Or', { weeks: WEEKS })}</p>
        <p className="so-far">{t('insightsCard.ofWeeksSoFar', { good, weeks: WEEKS })}</p>
        <ol className="week-days six">
          {Array.from({ length: WEEKS }, (_, i) => (
            <li key={i} className={i < good ? 'done' : i === good ? 'today' : 'ahead'}>
              <span className="week-date">{i < good ? <Check size={16} /> : i + 1}</span>
              <span className="visually-hidden">
                {i < good
                  ? t('insightsCard.done')
                  : i === good
                    ? t('insightsCard.thisWeek')
                    : t('insightsCard.toCome')}
              </span>
            </li>
          ))}
        </ol>
        <p className="row-sub">{thisWeek(data.weeks)}</p>
      </>
    );
  if (!data.lifts)
    return (
      <>
        <p className="row-sub explain">{t('insightsCard.youveLoggedEnoughWeeksTo')}</p>
        <PlusLock token={token} feature={t('insightsCard.whatsWorking')} />
      </>
    );
  const found = patterns(data, weightUnit());
  return (
    <>
      <p className="row-sub explain">{t('insightsCard.yourFoodNextToYour', { good })}</p>
      {found.length ? (
        <>
          <div className="findings">
            {found.slice(0, all ? undefined : 1).map((f) => (
              <div className="finding" key={f.title}>
                <h3>{f.title}</h3>
                <p className="row-sub">{f.measure}</p>
                <dl className="bar-list">
                  {f.rows.map((r) => (
                    <div key={r.label}>
                      <dt>
                        {r.label}
                        <span className="bar-note">
                          {t('insightsCard.weeks', { weeks: r.weeks })}
                        </span>
                      </dt>
                      <dd>
                        <Meter value={Math.max(0, r.value)} max={f.rows[0].value} />
                      </dd>
                      <dd>{r.text}</dd>
                    </div>
                  ))}
                </dl>
              </div>
            ))}
          </div>
          <p className="hint">{t('insightsCard.theseArePatternsNotProof')}</p>
          {found.length > 1 && (
            <div className="card-actions">
              <button
                className="outline-btn"
                type="button"
                aria-expanded={all}
                onClick={() => setAll(!all)}
              >
                {all
                  ? t('insightsCard.showLess')
                  : t('insightsCard.showAll', { count: found.length })}
              </button>
            </div>
          )}
        </>
      ) : (
        <>
          <p className="so-far">{t('insightsCard.nothingStandsOutYet')}</p>
          <p className="row-sub">{t('insightsCard.betterLiftsAndMoreSets')}</p>
        </>
      )}
    </>
  );
}
