import { useEffect, useState } from 'react';
import { deleteAccount, deleteAvatar, eraseAccount, openPortal, putAvatar } from './api';
import { toAvatar } from './avatar';
import ChangeEmailForm from './ChangeEmailForm';
import ChangeNameForm from './ChangeNameForm';
import ChangePasswordForm from './ChangePasswordForm';
import {
  clock,
  restSeconds as savedRestSeconds,
  rirShown,
  saveRestSeconds,
  saveRirShown,
} from './Draft';
import { forgetDraft } from './draftSync';
import ErrorMsg from './ErrorMsg';
import Fold from './Fold';
import Notice from './Notice';
import { startExport, useExport, watchExport } from './exportJob';
import UpgradeDialog from './UpgradeDialog';
import { displayName } from './names';
import PasswordInput from './PasswordInput';
import ProfilePhoto from './ProfilePhoto';
import Reminders from './Reminders';
import { inPhoneApp, onPhone, pushState, turnOffPush, turnOnPush } from './push';
import { providerName, signInWith, socialProviders } from './socialSignIn';
import TwoFactorDisable from './TwoFactorDisable';
import TwoFactorSetup from './TwoFactorSetup';
import MeasurementsCard from './MeasurementsCard';
import { forget, userIdOf, useWaiting } from './outbox';
import SupportForm from './SupportForm';
import { recipesShown, showRecipes } from './recipes';
import { saveWeightUnit, weightUnit } from './units';
import { everyText, saveWeighInEvery, weighInEvery } from './weighIn';
import { saveWaterGoal, waterGoal, waterText, waterUnit } from './water';
import useSubmit from './useSubmit';
import { dayKey } from './week';
import { setTheme, useTheme } from './theme';
import useModal, { closeOnBackdrop, focusOnOpen } from './useModal';
import WeightCard from './WeightCard';
import { ComingUp } from './WhatsNew';

// Settings behind the home screen: rows, and the settings themselves folded away, with the bigger parts (My exercises,
// Import, Progress, Admin) on pages of their own. Its state resets whenever it closes, including on logout.
export default function AccountScreen({
  token,
  isAdmin,
  has2fa,
  plus,
  profile, // null until App has loaded it
  onProfileChanged,
  onTokenChanged,
  onOpen, // opens another page: 'admin', 'progress', 'exercises' or 'import'
  weigh, // opens with the Weight pop-up: a reminder to weigh in was tapped
  tabs, // { workout, calories }: whether each tab shows
  onTabChanged, // (tab, on)
  onLogOut,
  onSignedOut,
}) {
  // 'name', 'email', 'password', '2fa' or null: the row whose form is showing
  const [open, setOpen] = useState(null);
  const [notice, setNotice] = useState('');
  const [measuring, setMeasuring] = useState(weigh ? 'weight' : null); // 'weight' or 'body': the card open in a pop-up
  const [comingUp, setComingUp] = useState(false); // Help's What's coming up pop-up
  const deleting = useSubmit();
  const billing = useSubmit();
  const [upgrading, setUpgrading] = useState(false);
  const [deletePassword, setDeletePassword] = useState('');
  const [confirming, setConfirming] = useState(null); // 'deactivate', 'delete' or null: the danger zone's open form
  // False for a member who joined with Apple or Google and has no password (an older API sends nothing)
  const hasPassword = profile?.hasPassword !== false;
  // Without a password, leaving is confirmed by signing in again with a linked service, one this
  // device offers if it can
  const linked = profile?.logins ?? [];
  const confirmWith = linked.find((p) => socialProviders.includes(p)) ?? linked[0];
  // Blank for some who joined with Apple or Google
  const name = [profile?.firstName, profile?.lastName].filter(Boolean).join(' ');
  const exporting = useExport();
  useEffect(watchExport, []);
  const [showRir, setShowRir] = useState(rirShown);
  const [recipesOn, setRecipesOn] = useState(recipesShown);
  // The same reading and default the workout timer uses
  const [restSeconds, setRestSeconds] = useState(() => String(savedRestSeconds()));
  const [weighIn, setWeighIn] = useState(() => String(weighInEvery()));
  const [waterGoalMl, setWaterGoalMl] = useState(() => String(waterGoal()));
  const [unit, setUnit] = useState(weightUnit);
  const waiting = useWaiting(token, 'workout');
  const theme = useTheme();
  const [push, setPush] = useState(() => pushState(userIdOf(token)));
  const pushing = useSubmit();
  const photo = useSubmit();
  const [photoSavedAt, setPhotoSavedAt] = useState(0); // a new value restarts the 3 s timer

  useEffect(() => {
    if (!photoSavedAt) return;
    const timer = setTimeout(() => setPhotoSavedAt(0), 3000);
    return () => clearTimeout(timer);
  }, [photoSavedAt]);

  // Mirrors can_join in billing.rs: only these can start a new subscription; the rest manage theirs
  const status = profile?.membershipStatus;
  const canJoin = !status || status === 'canceled' || status === 'incomplete_expired';
  // Paid up: a quiet card with Manage membership. past_due still has Plus but must fix their card
  const purchased = plus && !isAdmin && status !== 'past_due';
  const until = profile?.membershipEndsAt
    ? new Date(profile.membershipEndsAt).toLocaleDateString(undefined, {
        day: 'numeric',
        month: 'short',
      })
    : '';
  function plusLine() {
    if (isAdmin) return 'Included free for admins.';
    if (status === 'past_due') return 'Your last payment failed. Update your card to keep Plus.';
    if (status === 'trialing') return `Free trial until ${until}`;
    if (plus) return `Paid until ${until}`;
    return 'Barcode scanner, recipes, progress charts, weekly sets against a target and a year of muscle history.';
  }

  // Sends the browser to Stripe's Customer Portal to change card or cancel
  function manage() {
    billing.run(async () => {
      const { url } = await openPortal(token);
      window.location.assign(url);
    });
  }

  function toggle(row) {
    setNotice('');
    setOpen(open === row ? null : row);
  }

  function handleDelete(event) {
    event.preventDefault();
    deleting.run(async () => {
      let confirmation = { password: deletePassword };
      if (!hasPassword) {
        const proof = await signInWith(confirmWith);
        if (!proof) return; // they closed the sheet
        confirmation = { provider: proof.provider, idToken: proof.idToken };
      }
      if (confirming === 'delete') {
        await eraseAccount(token, confirmation);
        // None of it stays on this phone either: the workout in progress, and workouts and foods
        // waiting to upload, which logging out keeps. Logging out (onSignedOut) clears the rest
        forgetDraft(userIdOf(token));
        forget(token);
        onSignedOut('Your account and all its data are deleted.');
      } else {
        await deleteAccount(token, confirmation);
        onSignedOut();
      }
    });
  }

  const manageButton = (className) => (
    <button className={className} type="button" disabled={billing.loading} onClick={manage}>
      {billing.loading ? 'Opening…' : 'Manage membership'}
    </button>
  );

  // Upgrade, or Manage membership (paid up, past_due, paused...); nothing for admins
  function plusButton() {
    if (isAdmin) return null;
    // Its place held while the profile loads: on a phone it sits under the text, making the card taller
    if (!profile) {
      return (
        <span className="outline-btn" aria-hidden="true">
          <span className="skeleton-text">Manage membership</span>
        </span>
      );
    }
    if (purchased) return manageButton('outline-btn');
    if (canJoin) {
      return (
        <button className="pill-btn filled" type="button" onClick={() => setUpgrading(true)}>
          Upgrade
        </button>
      );
    }
    return manageButton('outline-btn');
  }

  // A row's text held while the profile loads, its words hidden on grey
  const wait = (text) => (
    <span className="skeleton-text" aria-hidden="true">
      {text}
    </span>
  );

  // Who a member's messages come from; nobody, for most
  const writer = [profile?.isCoach && 'a client', profile?.hasPt && 'your PT']
    .filter(Boolean)
    .join(' or ');
  const pushSub = {
    blocked: inPhoneApp()
      ? 'Blocked in your phone’s Settings, under Notifications'
      : 'Blocked in your browser’s settings for this site',
    install: 'On an iPhone, add Repnetic to your home screen first',
    wait: 'Turning on…',
  }[push];

  // A row with an on/off switch, kept on this device
  const switchRow = (id, label, sub, checked, onChange, disabled = false) => (
    <div className="row static">
      <label className="row-text" htmlFor={id}>
        {label}
        <span className="row-sub">{sub}</span>
      </label>
      <input
        id={id}
        type="checkbox"
        className="switch"
        role="switch"
        checked={checked}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
      />
    </div>
  );

  // A row with a drop-down, kept on this device. options: [value, text] pairs
  const selectRow = (id, label, sub, value, options, onChange) => (
    <div className="row static">
      <label className="row-text" htmlFor={id}>
        {label}
        {sub && <span className="row-sub">{sub}</span>}
      </label>
      <select
        id={id}
        className="role-select"
        value={value}
        onChange={(e) => onChange(e.target.value)}
      >
        {options.map(([v, text]) => (
          <option key={v} value={v}>
            {text}
          </option>
        ))}
      </select>
    </div>
  );

  // A row that opens a page of its own, or a pop-up
  const pageRow = (label, sub, onClick) => (
    <button className="row" type="button" onClick={onClick}>
      <span className="row-text">
        {label}
        <span className="row-sub">{sub}</span>
      </span>
      <span className="open-word" aria-hidden="true">
        Open
      </span>
    </button>
  );

  return (
    <main className="admin-content">
      <div className="page-head">
        <h1 className="page-title">Account</h1>
      </div>
      <Notice>{notice}</Notice>

      <div className="account">
        <aside className="card hero profile-card">
          {profile ? (
            <>
              <div className="profile-avatar" aria-hidden="true">
                <ProfilePhoto profile={profile} />
              </div>
              <div className="profile-who">
                <div className="profile-name">{displayName(profile)}</div>
                <div className="profile-email">{profile.email}</div>
                <span className={`status${plus ? ' on' : ''}`}>
                  {isAdmin ? 'Admin' : plus ? 'Plus' : 'Free plan'}
                </span>
              </div>
              <div className="profile-links">
                <label className="link-btn">
                  Change photo
                  {/* Hidden from view but not from the keyboard, so Tab reaches it */}
                  <input
                    type="file"
                    accept="image/*"
                    className="visually-hidden"
                    onChange={(e) => {
                      const file = e.target.files[0];
                      // Cleared so the same photo can be picked again; a cancelled pick has no file
                      e.target.value = '';
                      if (!file) return;
                      photo.run(async () => {
                        const image = await toAvatar(file);
                        await putAvatar(token, image);
                        onProfileChanged((p) => ({ ...p, avatar: image }));
                        setPhotoSavedAt(Date.now());
                      });
                    }}
                  />
                </label>
                {profile.avatar && (
                  <button
                    className="link-btn danger"
                    type="button"
                    disabled={photo.loading}
                    onClick={() =>
                      photo.run(async () => {
                        await deleteAvatar(token);
                        onProfileChanged((p) => ({ ...p, avatar: null }));
                      })
                    }
                  >
                    Remove photo
                  </button>
                )}
              </div>
              {photoSavedAt > 0 && (
                <p key={photoSavedAt} className="msg success photo-saved" role="status">
                  Photo saved.
                </p>
              )}
              <ErrorMsg>{photo.message}</ErrorMsg>
            </>
          ) : (
            // Its place held while the profile loads, so the card doesn't jump when it comes
            <>
              <div className="profile-avatar" aria-hidden="true" />
              <div className="profile-who" aria-hidden="true">
                <div className="profile-name">
                  <span className="skeleton-text">Your name</span>
                </div>
                <div className="profile-email">
                  <span className="skeleton-text">you@example.com</span>
                </div>
                <span className="status">
                  <span className="skeleton-text">Plus</span>
                </span>
              </div>
              <div className="profile-links" aria-hidden="true">
                <span className="link-btn">
                  <span className="skeleton-text">Change photo</span>
                </span>
              </div>
            </>
          )}
        </aside>

        <div className="account-cards">
          {/* The one white panel only when there's something to do: join, or fix a payment */}
          <section
            className={purchased || isAdmin || !profile ? 'card split' : 'card split plus'}
            aria-labelledby="plus-title"
          >
            <div>
              <h2 id="plus-title" className="section-title">
                Repnetic Plus
              </h2>
              <p className="row-sub">
                {profile || isAdmin ? (
                  plusLine()
                ) : (
                  <span className="skeleton-text" aria-hidden="true">
                    Paid until 12 Jan
                  </span>
                )}
              </p>
              <ErrorMsg>{billing.message}</ErrorMsg>
            </div>
            {plusButton()}
          </section>
          {upgrading && <UpgradeDialog token={token} onClose={() => setUpgrading(false)} />}

          {/* Here, not on Calories, which had too much on it; each opens in a pop-up. The calorie
              target still follows the latest weight: Calories loads it again each time it opens */}
          <section aria-labelledby="measure-title">
            <h2 id="measure-title" className="group-title">
              Progress and measurements
            </h2>
            <div className="group">
              {pageRow('Progress', 'Your lifts, muscles trained and sets this week', () =>
                onOpen('progress'),
              )}
              {pageRow('Weight', "Today's weigh-in, and your trend", () => setMeasuring('weight'))}
              {pageRow('Body measurements', 'Waist, chest, hips, arm and thigh', () =>
                setMeasuring('body'),
              )}
            </div>
          </section>
          {measuring && (
            <MeasureSheet which={measuring} token={token} onClose={() => setMeasuring(null)} />
          )}

          {/* Kept on this device, like the workout in progress; name, sign-in and data are the account's */}
          <section className="settings" aria-labelledby="settings-title">
            <h2 id="settings-title" className="group-title">
              Settings
            </h2>
            <Fold
              name="settings-workouts"
              title="Workouts"
              sub="Unit, rest, RIR, my exercises, import"
            >
              <div className="group">
                {selectRow(
                  'weight-unit',
                  'Weight unit',
                  null,
                  unit,
                  ['kg', 'lb'].map((u) => [u, u]),
                  (v) => {
                    setUnit(v);
                    saveWeightUnit(v);
                  },
                )}
                {selectRow(
                  'rest-seconds',
                  'Default rest',
                  'Each exercise can have its own in a workout',
                  restSeconds,
                  [60, 90, 120, 180, 240, 300].map((s) => [s, clock(s * 1000)]),
                  (v) => {
                    setRestSeconds(v);
                    saveRestSeconds(v);
                  },
                )}
                {switchRow(
                  'show-rir',
                  'Show RIR on sets',
                  'How many more reps you could have done',
                  showRir,
                  (on) => {
                    setShowRir(on);
                    saveRirShown(on);
                  },
                )}
                {pageRow('My exercises', 'Ones the library is missing', () => onOpen('exercises'))}
                {pageRow('Import workouts', "From another app's CSV export", () =>
                  onOpen('import'),
                )}
                {switchRow(
                  'show-workout',
                  'Workout tab',
                  'Past workouts stay in History either way',
                  tabs.workout,
                  (on) => onTabChanged('workout', on),
                )}
              </div>
            </Fold>
            <Fold name="settings-food" title="Food and weight" sub="Weigh-ins, water goal, recipes">
              <div className="group">
                {selectRow(
                  'weigh-in-every',
                  'Weigh in',
                  'The Weight card shows when it’s due',
                  weighIn,
                  [1, 2, 3, 4, 5, 6, 7].map((days) => [days, everyText(days)]),
                  (v) => {
                    setWeighIn(v);
                    saveWeighInEvery(v);
                  },
                )}
                {selectRow(
                  'water-goal',
                  'Water goal',
                  'The Water card on Calories',
                  waterGoalMl,
                  [1500, 2000, 2500, 3000, 3500, 4000].map((ml) => [
                    ml,
                    waterText(ml, waterUnit(unit)),
                  ]),
                  (v) => {
                    setWaterGoalMl(v);
                    saveWaterGoal(v);
                  },
                )}
                {switchRow(
                  'show-recipes',
                  'Recipes',
                  'On Calories and in Add food. Your recipes are kept either way',
                  recipesOn,
                  (on) => {
                    setRecipesOn(on);
                    showRecipes(on);
                  },
                )}
                {switchRow(
                  'show-calories',
                  'Calories tab',
                  'Your entries are kept either way',
                  tabs.calories,
                  (on) => onTabChanged('calories', on),
                )}
              </div>
            </Fold>
            <Fold
              name="settings-app"
              title="App"
              sub={
                push && writer
                  ? 'Message notifications, reminders, dark mode'
                  : push
                    ? 'Reminders, dark mode'
                    : 'Dark mode'
              }
            >
              <div className="group">
                {push &&
                  writer &&
                  switchRow(
                    'message-push',
                    'Message notifications',
                    pushSub ?? `On this ${onPhone() ? 'phone' : 'computer'}, when ${writer} writes`,
                    push === 'on',
                    (on) =>
                      pushing.run(async () => {
                        setPush(on ? 'wait' : 'off');
                        if (!on) return turnOffPush(token);
                        let now = 'off'; // it failed
                        try {
                          now = await turnOnPush(token);
                        } finally {
                          setPush(now);
                        }
                      }),
                    push === 'blocked' || push === 'install',
                  )}
                {pushing.message && (
                  <div className="row-panel">
                    <ErrorMsg>{pushing.message}</ErrorMsg>
                  </div>
                )}
                {push && (
                  <Reminders token={token} unit={unit} push={push} off={pushSub} onPush={setPush} />
                )}
                {switchRow(
                  'dark-mode',
                  'Dark mode',
                  "Starts with your phone's setting",
                  theme === 'dark',
                  (on) => setTheme(on ? 'dark' : 'light'),
                )}
              </div>
            </Fold>
            <Fold
              name="settings-sign-in"
              title="Name and sign-in"
              sub="Name, email, password, two-factor"
            >
              <div className="group">
                <div className="row static">
                  <span className="row-text">
                    Name
                    <span className="row-sub">
                      {profile ? name || 'Not added yet' : wait('Your name')}
                    </span>
                  </span>
                  <button
                    className="outline-btn"
                    type="button"
                    aria-expanded={open === 'name'}
                    disabled={!profile}
                    // "Change name", not one of three "Change"s in a screen reader's list of buttons
                    aria-label={
                      open === 'name' ? undefined : `${name || !profile ? 'Change' : 'Add'} name`
                    }
                    onClick={() => toggle('name')}
                  >
                    {open === 'name' ? 'Cancel' : name || !profile ? 'Change' : 'Add'}
                  </button>
                </div>
                {open === 'name' && (
                  <div className="row-panel">
                    <ChangeNameForm
                      token={token}
                      profile={profile}
                      onChanged={(firstName, lastName) => {
                        onProfileChanged((p) => ({ ...p, firstName, lastName }));
                        setOpen(null);
                        setNotice('Name saved.');
                      }}
                    />
                  </div>
                )}
                <div className="row static">
                  <span className="row-text">
                    Email
                    <span className="row-sub">
                      {profile ? profile.email : wait('you@example.com')}
                    </span>
                  </span>
                  <button
                    className="outline-btn"
                    type="button"
                    aria-expanded={open === 'email'}
                    disabled={!profile}
                    aria-label={open === 'email' ? undefined : 'Change email'}
                    onClick={() => toggle('email')}
                  >
                    {open === 'email' ? 'Cancel' : 'Change'}
                  </button>
                </div>
                {open === 'email' && (
                  <div className="row-panel">
                    <ChangeEmailForm
                      token={token}
                      hasPassword={hasPassword}
                      confirmWith={confirmWith}
                      onSent={(email) => {
                        setOpen(null);
                        setNotice(
                          `We've sent a link to ${email}. Open it within an hour to finish the change.`,
                        );
                      }}
                    />
                  </div>
                )}
                {/* Each row's one button opens its form below it, and becomes Cancel */}
                <div className="row static">
                  <span className="row-text">
                    Password
                    {!hasPassword && (
                      <span className="row-sub">
                        You sign in with {providerName(confirmWith)}. To add a password, use Forgot
                        password on the login screen.
                      </span>
                    )}
                  </span>
                  {hasPassword && (
                    <button
                      className="outline-btn"
                      type="button"
                      aria-expanded={open === 'password'}
                      aria-label={open === 'password' ? undefined : 'Change password'}
                      onClick={() => toggle('password')}
                    >
                      {open === 'password' ? 'Cancel' : 'Change'}
                    </button>
                  )}
                </div>
                {open === 'password' && (
                  <div className="row-panel">
                    <ChangePasswordForm
                      token={token}
                      onChanged={(t) => {
                        onTokenChanged(t);
                        setOpen(null);
                        setNotice('Password changed. Other devices have been logged out.');
                      }}
                    />
                  </div>
                )}
                <div className="row static">
                  <span className="row-text">
                    Two-factor authentication
                    <span className="row-sub">
                      {hasPassword || has2fa
                        ? 'A code from an authenticator app each time you log in'
                        : 'Add a password first: it turns on with your password'}
                    </span>
                  </span>
                  <span className={`status${has2fa ? ' on' : ''}`}>{has2fa ? 'On' : 'Off'}</span>
                  {(hasPassword || has2fa) && (
                    <button
                      className="outline-btn"
                      type="button"
                      aria-expanded={open === '2fa'}
                      onClick={() => toggle('2fa')}
                    >
                      {open === '2fa' ? 'Cancel' : has2fa ? 'Turn off' : 'Turn on'}
                    </button>
                  )}
                </div>
                {open === '2fa' && (
                  <div className="row-panel">
                    {has2fa ? (
                      <TwoFactorDisable
                        token={token}
                        // Turning 2FA off signs out every session, this one included
                        onDisabled={() => onSignedOut('Two-factor is off. Log in again.')}
                      />
                    ) : (
                      <TwoFactorSetup
                        token={token}
                        onTokenChanged={onTokenChanged}
                        // Turning 2FA on signs out every session, this one included
                        onEnabled={() =>
                          onSignedOut('Two-factor is on. Log in again with your code.')
                        }
                      />
                    )}
                  </div>
                )}
              </div>
            </Fold>
            <Fold name="settings-data" title="Your data" sub="Export, privacy policy, terms">
              <div className="group">
                <div className="row static">
                  <span className="row-text">
                    Export data
                    <span className="row-sub">
                      {exporting?.state === 'working'
                        ? 'You can leave this page. We’ll tell you when it’s ready.'
                        : 'All your workouts, food, weigh-ins, water and measurements, as a spreadsheet'}
                    </span>
                  </span>
                  <button
                    className="outline-btn"
                    type="button"
                    disabled={exporting?.state === 'working'}
                    onClick={() => startExport(token)}
                  >
                    {exporting?.state !== 'working'
                      ? 'Export'
                      : exporting.percent === null
                        ? 'Exporting…'
                        : `Exporting ${exporting.percent}%`}
                  </button>
                </div>
                {pageRow('Privacy policy', 'What Repnetic keeps and who sees it', () =>
                  onOpen('privacy'),
                )}
                {pageRow('Terms', 'Plus, refunds, and training safely', () => onOpen('terms'))}
              </div>
              <ErrorMsg>{exporting?.state === 'failed' && exporting.message}</ErrorMsg>
            </Fold>
            <Fold
              name="settings-help"
              title="Help"
              sub="What’s coming up, report a problem, send an idea"
            >
              <div className="group">
                {pageRow('What’s coming up', 'What we’re working on next', () => setComingUp(true))}
              </div>
              <SupportForm token={token} email={profile?.email} />
            </Fold>
          </section>
          {comingUp && <ComingUp token={token} onClose={() => setComingUp(false)} />}

          {isAdmin && (
            <section aria-labelledby="admin-title">
              <h2 id="admin-title" className="group-title">
                Admin
              </h2>
              <div className="group">
                {pageRow('Manage users', 'Members, reset links and the exercise library', () =>
                  onOpen('admin'),
                )}
              </div>
            </section>
          )}

          <div>
            {waiting > 0 && (
              <p className="hint">
                {waiting} {waiting === 1 ? 'workout is' : 'workouts are'} still waiting to upload.
                Logging out keeps them on this device until you log in here again.
              </p>
            )}
            <button className="outline-btn wide" type="button" onClick={onLogOut}>
              Log out
            </button>
          </div>

          <Fold name="settings-leave" title="Deactivate or delete account">
            <div className="group leave">
              <div className="row static">
                <span className="row-text">
                  <span className="row-sub">
                    Deactivating can be undone. Deleting removes your account and all its data for
                    good.
                  </span>
                </span>
                <div className="head-actions">
                  <button
                    className="outline-btn danger"
                    type="button"
                    aria-expanded={confirming === 'deactivate'}
                    onClick={() => setConfirming('deactivate')}
                  >
                    Deactivate
                  </button>
                  <button
                    className="outline-btn danger"
                    type="button"
                    aria-expanded={confirming === 'delete'}
                    onClick={() => setConfirming('delete')}
                  >
                    Delete
                  </button>
                </div>
              </div>
              {confirming && (
                <div className="row-panel">
                  <form onSubmit={handleDelete}>
                    <p className="hint">
                      {confirming === 'delete'
                        ? 'This deletes your account, workouts, food log and weigh-ins for good. It can’t be undone, so export your data first if you want a copy.'
                        : 'This deactivates your account. You can reactivate it from the login screen.'}
                      {!hasPassword &&
                        ` ${providerName(confirmWith)} asks you to confirm it's you.`}
                    </p>
                    {hasPassword && (
                      <div className="field">
                        <label htmlFor="delete-password">Password</label>
                        <PasswordInput
                          id="delete-password"
                          autoComplete="current-password"
                          value={deletePassword}
                          onChange={(e) => setDeletePassword(e.target.value)}
                        />
                      </div>
                    )}
                    <ErrorMsg>{deleting.message}</ErrorMsg>
                    <button className="login-btn danger" type="submit" disabled={deleting.loading}>
                      {confirming === 'delete' ? 'Delete account forever' : 'Deactivate account'}
                    </button>
                    <button
                      className="link-btn"
                      type="button"
                      disabled={deleting.loading}
                      onClick={() => {
                        setConfirming(null);
                        setDeletePassword('');
                        deleting.setMessage('');
                      }}
                    >
                      Cancel
                    </button>
                  </form>
                </div>
              )}
            </div>
          </Fold>
        </div>
      </div>
    </main>
  );
}

// Weight or Body measurements for today, in a pop-up. The card is the pop-up, so it looks as it did on
// a page: inside a .sheet, the sheet's own text styles would change the card's
function MeasureSheet({ which, token, onClose }) {
  const ref = useModal();
  // Body measurements: the cursor in the box, as that's what it's opened for. Weight waits for a tap
  useEffect(() => {
    if (which === 'measurements')
      return focusOnOpen(ref.current, ref.current.querySelector('#measurement'));
  }, [ref, which]);
  const today = dayKey(new Date());
  const done = (
    <div className="sheet-actions">
      <button className="pill-btn filled" type="button" onClick={onClose}>
        Done
      </button>
    </div>
  );
  return (
    <dialog
      ref={ref}
      className="card-sheet"
      aria-labelledby={which === 'weight' ? 'weight-title' : 'measurements-title'}
      // Tapping outside closes it
      closedby="any"
      onCancel={onClose}
      onClick={closeOnBackdrop(onClose)}
    >
      {which === 'weight' ? (
        <WeightCard token={token} date={today} isToday>
          {done}
        </WeightCard>
      ) : (
        <MeasurementsCard token={token} date={today} isToday>
          {done}
        </MeasurementsCard>
      )}
    </dialog>
  );
}
