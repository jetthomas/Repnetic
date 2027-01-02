import Brand from './Brand';
import DraftAsk from './DraftAsk';
import { Dumbbell, Utensils } from './icons';
import OfflineCalories from './OfflineCalories';
import RetryIn from './RetryIn';
import SegmentedNav from './SegmentedNav';
import WorkoutScreen from './WorkoutScreen';
import { t } from './text';

// Opened with no signal by a member who stayed logged in: only the workout and calories screens,
// saving to this phone. token: set once signed in again. tab: 'workout' or 'calories'; calories: whether
// that tab is on. done: the workout is finished and saved here
export default function OfflineApp({
  token,
  serverDown,
  calories,
  tab,
  onTab,
  done,
  onDone,
  onRetry,
  onOpenCalories,
}) {
  return (
    <div className="admin-page">
      {calories && (
        <header className="nav">
          <Brand />
          <SegmentedNav
            className="nav-links"
            label={t('app.main')}
            items={[
              { value: 'workout', label: t('app.workout'), icon: <Dumbbell /> },
              { value: 'calories', label: t('app.calories'), icon: <Utensils /> },
            ]}
            value={tab}
            onChange={onTab}
          />
        </header>
      )}
      {/* Its height held once signed in, so the page under it stays put */}
      <p className="offline-note">
        {token ? (
          t('app.backOnline')
        ) : (
          <>
            {serverDown ? t('app.ourServerIsDown') : t('app.noSignal')} <RetryIn onTry={onRetry} />
          </>
        )}
      </p>
      {tab === 'calories' && <OfflineCalories online={!!token} onOnline={onOpenCalories} />}
      {/* Kept mounted behind Calories, so a rest keeps counting down and its alert stays set */}
      <div hidden={tab === 'calories'}>
        {done ? (
          <main className="admin-content">
            <p className="hint" role="status">
              {t('app.yourWorkoutIsSavedOn')}
            </p>
          </main>
        ) : (
          <WorkoutScreen token={token} onDone={onDone} />
        )}
      </div>
      <DraftAsk />
    </div>
  );
}
