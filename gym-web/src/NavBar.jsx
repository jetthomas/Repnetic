import {
  getClients,
  getHealth,
  getMyCoach,
  getRoutines,
  getUsers,
  getWater,
  getWorkouts,
} from './api';
import { Dumbbell, Grid, Shield, UserCheck, Users, Utensils } from './icons';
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
// Admins also get an Admin tab (the server checks again on every admin request), PTs a Clients
// tab, and a member with a PT (or messages from one they had) a PT tab, both from the profile.
// unread: useUnread's
export default function NavBar({
  token,
  profile,
  page,
  isAdmin,
  showCalories,
  showWorkout,
  unread = [],
  onNavigate,
}) {
  const waiting = useWaiting(token);
  const news = (coach) => unread.reduce((n, c) => n + (c.coach === coach ? c.count : 0), 0);
  const tabs = [
    { value: 'home', label: 'Dashboard', icon: <Grid /> },
    showWorkout && { value: 'workout', label: 'Workout', icon: <Dumbbell /> },
    showCalories && { value: 'calories', label: 'Calories', icon: <Utensils /> },
    profile?.isCoach && { value: 'clients', label: 'Clients', icon: <Users />, count: news(true) },
    (profile?.hasPt || profile?.pastPt) && {
      value: 'coach',
      label: 'PT',
      icon: <UserCheck />,
      count: news(false),
    },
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
      ],
      admin: [['users', getUsers]],
      clients: [['clients', getClients]],
      coach: [['my-coach', getMyCoach]],
    };
    for (const [name, load] of loads[tab] ?? []) prefetch(name, () => load(token));
  }

  return (
    <header className="nav">
      {/* First on Tab, so a keyboard needn't step through every tab to reach the page. Each screen
          draws its own <main>, so it finds whichever is showing */}
      <a
        className="skip-link"
        href="#"
        onClick={(e) => {
          e.preventDefault();
          const main = document.querySelector('main');
          main.tabIndex = -1;
          main.focus();
        }}
      >
        Skip to content
      </a>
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
        {/* Not on phones, where it's one more button in a full bar: Account has the switch too */}
        <div className="account-track nav-theme-track">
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
                <span className="visually-hidden">Account </span>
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
