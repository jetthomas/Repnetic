import { getInsights, getMuscles, getRecords } from './api';
import lastWeek, { weekStats } from './lastWeek';
import { Body } from './musclemap';
import { muscleName, shade } from './muscles';
import StatRow from './StatRow';
import useLoad, { prefetch } from './useLoad';
import { t } from './text';

// The last 7 days at a glance: the muscles trained on a body map, then how much. The figures come from
// the workouts History already loaded. A line, not three zeros, for a quiet week; "–" for time when
// none was recorded (workouts logged afterwards). The Progress page has every muscle's number.
// `workouts` undefined: still loading, so the body's unshaded and the figures are on grey
export default function RecapCard({ token, plus, workouts, onOpenProgress }) {
  const waiting = !workouts;
  const week = lastWeek(workouts ?? []);
  const quiet = !waiting && week.workouts === 0;
  const {
    data: rows,
    error,
    reload,
  } = useLoad(
    () => (quiet || waiting ? null : getMuscles(token, 7)),
    [token, quiet, waiting],
    'week-muscles',
  );
  const trained = (rows ?? []).filter((r) => r.sets > 0).sort((a, b) => b.sets - a.sets);

  return (
    <section className="card recap" aria-labelledby="recap-card-title">
      <h2 id="recap-card-title" className="section-title">
        {t('recapCard.last7Days')}
      </h2>
      {quiet && <p className="hint">{t('recapCard.noWorkoutsInTheLast')}</p>}
      {!quiet && error && (
        <>
          <p className="hint">{t('recapCard.yourMusclesCouldntLoad')}</p>
          <button className="outline-btn" type="button" onClick={reload}>
            {t('recapCard.tryAgain')}
          </button>
        </>
      )}
      {!quiet && !error && (
        <>
          <p className="row-sub">{t('recapCard.theRedderTheMuscleThe')}</p>
          {/* Drawn unshaded while the sets load, so nothing moves when they come */}
          <div className="recap-figure" aria-hidden="true">
            <Body shades={Object.fromEntries(trained.map((r) => [r.muscle, shade(r.sets)]))} />
          </div>
          {trained.length > 0 && (
            <p className="visually-hidden">
              {t('recapCard.setsForEachMuscle', {
                list: trained.map((r) => `${muscleName(r.muscle)} ${r.sets}`).join(', '),
              })}
            </p>
          )}
        </>
      )}
      {!quiet && (
        <StatRow
          stats={weekStats(week)}
          {...(waiting && { className: 'stat-grid stat-row waiting', 'aria-hidden': true })}
        />
      )}
      <button
        className="outline-btn wide"
        type="button"
        onClick={onOpenProgress}
        // A mouse resting on it: the page loads before the click (the names are ProgressPage.jsx's)
        onPointerEnter={(e) => {
          if (e.pointerType !== 'mouse') return;
          prefetch(`insights-${plus}`, () => getInsights(token));
          prefetch('records', () => getRecords(token));
        }}
      >
        {t('recapCard.seeProgress')}
      </button>
    </section>
  );
}
