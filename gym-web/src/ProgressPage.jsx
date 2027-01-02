import { useState } from 'react';
import { getInsights, getRecords } from './api';
import InsightsCard from './InsightsCard';
import MuscleMap, { Body } from './musclemap';
import usePageShape from './pageShape';
import RecordsCard from './RecordsCard';
import UpgradeDialog from './UpgradeDialog';
import useLoad from './useLoad';
import YearReview from './YearReview';
import YourLifts from './YourLifts';
import { t } from './text';

// The Progress page's cards. `tabs`: which of Workout and Calories the member has on (App.jsx).
// Free members get their records and muscles, then one card for all that Plus adds
export default function ProgressPage({ token, plus, tabs, onOpenWorkout }) {
  const free = plus === false;
  // Named by plus too, so it loads again when they get it: the free answer has no lifts in it
  const insights = useLoad(
    () => (tabs.workout ? getInsights(token) : null),
    [token, tabs.workout],
    `insights-${plus}`,
  );
  const records = useLoad(
    () => (tabs.workout ? getRecords(token) : null),
    [token, tabs.workout],
    'records',
  );
  // No workout yet: every card would be empty, so one card says how it starts. Both are asked, as a
  // workout may have no record in it. While they load, whether there was one last time
  const none =
    records.data && insights.data
      ? !records.data.length && insights.data.weeks.every((w) => !w.workouts)
      : undefined;
  const { workouts } = usePageShape(token, { workouts: none === undefined ? undefined : !none });
  if (workouts === false && !records.error && !insights.error)
    return (
      <section className="card hero new-progress" aria-labelledby="new-title">
        <div className="muscle-figure" aria-hidden="true">
          <Body shades={{}} />
        </div>
        <h2 id="new-title" className="card-title">
          {t('progressPage.yourProgressStartsWithYour')}
        </h2>
        <p className="row-sub">{t('progressPage.finishOneAndThisPage')}</p>
        <button className="pill-btn filled red wide start" type="button" onClick={onOpenWorkout}>
          {t('progressPage.startWorkout')}
        </button>
      </section>
    );
  return (
    <>
      {tabs.workout && <YearReview token={token} />}
      {tabs.workout && !free && <YourLifts token={token} plus={plus} insights={insights} />}
      {tabs.workout && <RecordsCard token={token} plus={plus} records={records} />}
      {/* It needs both, so it goes with either tab */}
      {tabs.calories && tabs.workout && !free && <InsightsCard token={token} insights={insights} />}
      <MuscleMap token={token} plus={plus} />
      {free && <MoreWithPlus token={token} />}
    </>
  );
}

function MoreWithPlus({ token }) {
  const [upgrading, setUpgrading] = useState(false);
  return (
    <section className="card more-plus" aria-labelledby="more-title">
      <h2 id="more-title" className="card-title">
        {t('progressPage.seeMoreWithPlus')}
      </h2>
      <ul>
        <li>{t('progressPage.aStrengthChartForEach')}</li>
        <li>{t('progressPage.whatsWorkingYourFoodNext')}</li>
        <li>{t('progressPage.setsAWeekForEach')}</li>
        <li>{t('progressPage.upToAYearOf')}</li>
      </ul>
      <button className="pill-btn filled" type="button" onClick={() => setUpgrading(true)}>
        {t('progressPage.upgradeToPlus')}
      </button>
      {upgrading && <UpgradeDialog token={token} onClose={() => setUpgrading(false)} />}
    </section>
  );
}
