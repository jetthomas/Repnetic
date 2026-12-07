import { Book, Dumbbell, Grid, Shield, Utensils } from './icons';
import logo from './logo.svg';
import { displayName, initials } from './names';
import { useWaiting } from './outbox';
import SegmentedNav from './SegmentedNav';
import { ThemeToggle } from './ThemeButton';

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

  return (
    <header className="nav">
      <span className="nav-brand">
        <img className="logo-mark" src={logo} alt="" />
        BarMetric
      </span>
      <SegmentedNav
        className="nav-links"
        label="Main"
        items={tabs}
        value={page}
        onChange={onNavigate}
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
                  {profile.avatar ? (
                    <img src={`data:image/jpeg;base64,${profile.avatar}`} alt="" />
                  ) : (
                    initials(profile)
                  )}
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
