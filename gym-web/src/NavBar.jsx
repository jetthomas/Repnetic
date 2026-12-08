import {
  getHealth,
  getMeasurements,
  getRoutines,
  getUsers,
  getWater,
  getWeights,
  getWorkouts,
} from './api';
import { Book, Dumbbell, Grid, Shield, Utensils } from './icons';
import Brand from './Brand';
import { loadDay } from './meals';
import { displayName } from './names';
import { useWaiting } from './outbox';
import ProfilePhoto from './ProfilePhoto';
import SegmentedNav from './SegmentedNav';
import { ThemeToggle } from './ThemeButton';
import { prefetch } from './useLoad';
import { dayKey } from './week';

// The bar across the top of every signed-in screen. Until the profile loads, or if it fails,
// the account button just says Account. On a phone the tabs move to a bar at the bottom.
// Admins also get an Admin tab (the server checks again on every admin request)
export default function NavBar({
  token,
  profile,
  page,
  isAdmin,
  showCalories,
  showWorkout,
  showRecipes,
  onNavigate,
}) {
  const waiting = useWaiting(token);
  const tabs = [
    { value: 'home', label: 'Dashboard', icon: <Grid /> },
    showWorkout && { value: 'workout', label: 'Workout', icon: <Dumbbell /> },
    showCalories && { value: 'calories', label: 'Calories', icon: <Utensils /> },
    // Plus: free members see it too, and find it locked (RecipesScreen.jsx)
    showRecipes && { value: 'recipes', label: 'Recipes', icon: <Book /> },
    isAdmin && { value: 'admin', label: 'Admin', icon: <Shield /> },
  ].filter(Boolean);

  // A tab with the mouse over it: its page's data loads before the click, so it opens full. The
  // names are the ones its screens give useLoad. Phones have no hover; a press opens the tab at once
  function preload(tab) {
    const today = dayKey(new Date());
    const loads = {
      workout: [
        ['routines', getRoutines],
        ['recent', getWorkouts],
      ],
      calories: [
        ['health', getHealth],
        [`day-${today}`, (t) => loadDay(t, today)],
        [`water-${today}`, (t) => getWater(t, today)],
        ['weights', getWeights],
        ['measurements', getMeasurements],
      ],
      admin: [['users', getUsers]],
    };
    for (const [name, load] of loads[tab] ?? []) prefetch(name, () => load(token));
  }

  return (
    <header className="nav">
      <Brand />
      <SegmentedNav
        className="nav-links"
        label="Main"
        items={tabs}
        value={page}
        onChange={onNavigate}
        onHover={preload}
      />
      <div className="nav-right">
        {waiting > 0 && (
          <span className="badge muted nav-waiting" role="status">
            {waiting} waiting to upload
          </span>
        )}
        <div className="account-track">
          <ThemeToggle className="nav-account nav-theme" />
        </div>
        {/* Its own track, so it looks like the tabs */}
        <div className="account-track">
          <button
            className="nav-account"
            type="button"
            aria-current={page === 'account' ? 'page' : undefined}
            onClick={() => onNavigate('account')}
          >
            {profile ? (
              <>
                <span className="visually-hidden">Account: </span>
                <span className="nav-name">{profile.firstName || displayName(profile)}</span>
                <span className="avatar" aria-hidden="true">
                  <ProfilePhoto profile={profile} />
                </span>
              </>
            ) : (
              'Account'
            )}
          </button>
        </div>
      </div>
    </header>
  );
}
