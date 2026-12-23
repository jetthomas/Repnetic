import { useState } from 'react';
import { getInsights, getRecords } from './api';
import InsightsCard from './InsightsCard';
import MuscleMap, { Body } from './musclemap';
import RecordsCard from './RecordsCard';
import UpgradeDialog from './UpgradeDialog';
import useLoad from './useLoad';
import YearReview from './YearReview';
import YourLifts from './YourLifts';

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
  // workout may have no record in it
  if (records.data?.length === 0 && insights.data?.weeks.every((w) => !w.workouts))
    return (
      <section className="card hero new-progress" aria-labelledby="new-title">
        <div className="muscle-figure" aria-hidden="true">
          <Body shades={{}} />
        </div>
        <h2 id="new-title" className="card-title">
          Your progress starts with your first workout
        </h2>
        <p className="row-sub">
          Finish one and this page shows the muscles you trained and your best lift on every
          exercise.
        </p>
        <button className="pill-btn filled red wide start" type="button" onClick={onOpenWorkout}>
          Start workout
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
        See more with Plus
      </h2>
      <ul>
        <li>A strength chart for each of your lifts</li>
        <li>What&apos;s working: your food next to your lifts</li>
        <li>Sets a week for each muscle, against a target</li>
        <li>Up to a year of muscle history</li>
      </ul>
      <button className="pill-btn filled" type="button" onClick={() => setUpgrading(true)}>
        Upgrade to Plus
      </button>
      {upgrading && <UpgradeDialog token={token} onClose={() => setUpgrading(false)} />}
    </section>
  );
}
