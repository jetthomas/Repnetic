import { getInsights } from './api';
import InsightsCard from './InsightsCard';
import MuscleMap from './musclemap';
import RecordsCard from './RecordsCard';
import useLoad from './useLoad';
import WeeklySets from './WeeklySets';
import YourLifts from './YourLifts';

// The Progress page's cards. `tabs`: which of Workout and Calories the member has on (App.jsx)
export default function ProgressPage({ token, plus, tabs }) {
  // Named by plus too, so it loads again when they get it: the free answer has no lifts in it
  const insights = useLoad(
    () => (tabs.workout ? getInsights(token) : null),
    [token, tabs.workout],
    `insights-${plus}`,
  );
  return (
    <>
      {tabs.workout && <YourLifts token={token} plus={plus} insights={insights} />}
      {tabs.workout && <RecordsCard token={token} plus={plus} />}
      {/* It needs both, so it goes with either tab */}
      {tabs.calories && tabs.workout && <InsightsCard token={token} insights={insights} />}
      <MuscleMap token={token} plus={plus} />
      <WeeklySets token={token} plus={plus} />
    </>
  );
}
