import { useEffect, useState } from 'react';
import { deleteAccount, deleteAvatar, eraseAccount, getExport, openPortal, putAvatar } from './api';
import { toAvatar } from './avatar';
import ChangePasswordForm from './ChangePasswordForm';
import {
  clearDraft,
  clock,
  restSeconds as savedRestSeconds,
  rirShown,
  saveRestSeconds,
  saveRirShown,
} from './Draft';
import ErrorMsg from './ErrorMsg';
import { forgetExercises } from './exerciseCache';
import toCsv from './exportCsv';
import { Check, ChevronRight, LogOut } from './icons';
import UpgradeDialog from './UpgradeDialog';
import { displayName, initials } from './names';
import PasswordInput from './PasswordInput';
import { providerName, signInWith, socialProviders } from './socialSignIn';
import TwoFactorDisable from './TwoFactorDisable';
import TwoFactorSetup from './TwoFactorSetup';
import { forget, userIdOf, useWaiting } from './outbox';
import saveFile from './saveFile';
import SupportForm from './SupportForm';
import { saveWeightUnit, weightUnit } from './units';
import { everyText, saveWeighInEvery, weighInEvery } from './weighIn';
import { saveWaterGoal, waterGoal, waterText, waterUnit } from './water';
import useSubmit from './useSubmit';
import { dayKey } from './week';
import { setTheme, useTheme } from './theme';

// Settings behind the home screen: short labelled groups of rows, with the bigger parts (My exercises,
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
  tabs, // { workout, calories, recipes }: whether each tab shows
  onTabChanged, // (tab, on)
  onLogOut,
  onSignedOut,
}) {
  const [open, setOpen] = useState(null); // 'password', '2fa' or null: the row whose form is showing
  const [notice, setNotice] = useState('');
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
  const exporting = useSubmit();
  const [showRir, setShowRir] = useState(rirShown);
  // The same reading and default the workout timer uses
  const [restSeconds, setRestSeconds] = useState(() => String(savedRestSeconds()));
  const [weighIn, setWeighIn] = useState(() => String(weighInEvery()));
  const [waterGoalMl, setWaterGoalMl] = useState(() => String(waterGoal()));
  const [unit, setUnit] = useState(weightUnit);
  const waiting = useWaiting(token);
  const theme = useTheme();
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
  // Paid up: the card says Purchased. past_due still has Plus but must fix their card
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
        // None of it stays on this phone either: the workout in progress, ones waiting to upload,
        // and the copy of their exercises
        const me = userIdOf(token);
        clearDraft(me);
        forget(token);
        forgetExercises(me);
        onSignedOut('Your account and all its data are deleted.');
      } else {
        await deleteAccount(token, confirmation);
        onSignedOut();
      }
    });
  }

  // Saves the last 30 days as a CSV file
  function handleExport() {
    exporting.run(async () => {
      const data = await getExport(token);
      // The byte-order mark tells Excel the file is UTF-8, so names like "Crème brûlée" stay readable
      await saveFile(
        `barmetric-export-${dayKey(new Date())}.csv`,
        'text/csv;charset=utf-8',
        `\uFEFF${toCsv(data)}`,
      );
    });
  }

  const manageButton = (className) => (
    <button className={className} type="button" disabled={billing.loading} onClick={manage}>
      {billing.loading ? 'Opening…' : 'Manage membership'}
    </button>
  );

  // Purchased, Upgrade, or (a membership past_due, paused...) Manage; nothing for admins
  function plusButton() {
    if (isAdmin || !profile) return null;
    if (purchased) {
      return (
        <button className="pill-btn filled" type="button" disabled>
          <Check size={16} />
          Purchased
        </button>
      );
    }
    if (canJoin) {
      return (
        <button className="pill-btn filled" type="button" onClick={() => setUpgrading(true)}>
          Upgrade
        </button>
      );
    }
    return manageButton('outline-btn');
  }

  // A row with an on/off switch, kept on this device
  const switchRow = (id, label, sub, checked, onChange) => (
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
        onChange={(e) => onChange(e.target.checked)}
      />
    </div>
  );

  // A row that opens a page of its own, with a chevron to say so
  const pageRow = (label, sub, onClick) => (
    <button className="row" type="button" onClick={onClick}>
      <span className="row-text">
        {label}
        <span className="row-sub">{sub}</span>
      </span>
      <ChevronRight />
    </button>
  );

  return (
    <main className="admin-content">
      <div className="page-head">
        <h1 className="page-title">Account</h1>
      </div>
      {notice && (
        <p className="msg success" role="status">
          {notice}
        </p>
      )}

      <div className="account">
        <aside className="card profile-card">
          {profile && (
            <>
              <div className="profile-avatar" aria-hidden="true">
                {profile.avatar ? (
                  <img src={`data:image/jpeg;base64,${profile.avatar}`} alt="" />
                ) : (
                  initials(profile)
                )}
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
          )}
        </aside>

        <div className="account-cards">
          <section className="card split plus" aria-labelledby="plus-title">
            <div>
              <h2 id="plus-title" className="section-title">
                BarMetric Plus
              </h2>
              <p className="row-sub">{plusLine()}</p>
              {purchased && manageButton('link-btn inline')}
              <ErrorMsg>{billing.message}</ErrorMsg>
            </div>
            {plusButton()}
          </section>
          {upgrading && <UpgradeDialog token={token} onClose={() => setUpgrading(false)} />}

          <section aria-labelledby="security-title">
            <h2 id="security-title" className="group-title">
              Security
            </h2>
            <div className="group">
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
          </section>

          <section aria-labelledby="prefs-title">
            <h2 id="prefs-title" className="group-title">
              Preferences
            </h2>
            {/* Kept on this device, like the workout in progress */}
            <div className="group">
              <div className="row static">
                <label className="row-text" htmlFor="weight-unit">
                  Weight unit
                </label>
                <select
                  id="weight-unit"
                  className="role-select"
                  value={unit}
                  onChange={(e) => {
                    setUnit(e.target.value);
                    saveWeightUnit(e.target.value);
                  }}
                >
                  <option value="kg">kg</option>
                  <option value="lb">lb</option>
                </select>
              </div>
              <div className="row static">
                <label className="row-text" htmlFor="rest-seconds">
                  Default rest
                  <span className="row-sub">Each exercise can have its own in a workout</span>
                </label>
                <select
                  id="rest-seconds"
                  className="role-select"
                  value={restSeconds}
                  onChange={(e) => {
                    setRestSeconds(e.target.value);
                    saveRestSeconds(e.target.value);
                  }}
                >
                  {[60, 90, 120, 180, 240, 300].map((s) => (
                    <option key={s} value={s}>
                      {clock(s * 1000)}
                    </option>
                  ))}
                </select>
              </div>
              <div className="row static">
                <label className="row-text" htmlFor="weigh-in-every">
                  Weigh in
                  <span className="row-sub">The Weight card shows when it’s due</span>
                </label>
                <select
                  id="weigh-in-every"
                  className="role-select"
                  value={weighIn}
                  onChange={(e) => {
                    setWeighIn(e.target.value);
                    saveWeighInEvery(e.target.value);
                  }}
                >
                  {[1, 2, 3, 4, 5, 6, 7].map((days) => (
                    <option key={days} value={days}>
                      {everyText(days)}
                    </option>
                  ))}
                </select>
              </div>
              <div className="row static">
                <label className="row-text" htmlFor="water-goal">
                  Water goal
                  <span className="row-sub">The Water card on Calories</span>
                </label>
                <select
                  id="water-goal"
                  className="role-select"
                  value={waterGoalMl}
                  onChange={(e) => {
                    setWaterGoalMl(e.target.value);
                    saveWaterGoal(e.target.value);
                  }}
                >
                  {[1500, 2000, 2500, 3000, 3500, 4000].map((ml) => (
                    <option key={ml} value={ml}>
                      {waterText(ml, waterUnit(unit))}
                    </option>
                  ))}
                </select>
              </div>
              {switchRow(
                'dark-mode',
                'Dark mode',
                "Starts with your phone's setting",
                theme === 'dark',
                (on) => setTheme(on ? 'dark' : 'light'),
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
              {switchRow(
                'show-workout',
                'Workout tab',
                'Past workouts stay in History either way',
                tabs.workout,
                (on) => onTabChanged('workout', on),
              )}
              {switchRow(
                'show-calories',
                'Calories tab',
                'Your entries are kept either way',
                tabs.calories,
                (on) => onTabChanged('calories', on),
              )}
              {switchRow(
                'show-recipes',
                'Recipes tab',
                plus ? 'Your own recipes are kept either way' : 'Part of BarMetric Plus',
                tabs.recipes,
                (on) => onTabChanged('recipes', on),
              )}
            </div>
          </section>

          <section aria-labelledby="data-title">
            <h2 id="data-title" className="group-title">
              Your data
            </h2>
            <div className="group">
              {pageRow('My exercises', 'Ones the library is missing', () => onOpen('exercises'))}
              {pageRow('Progress', 'Muscles trained, and sets this week', () => onOpen('progress'))}
              {pageRow('Import workouts', "From another app's CSV export", () => onOpen('import'))}
              <div className="row static">
                <span className="row-text">
                  Export data
                  <span className="row-sub">
                    Your workouts, food log and weigh-ins from the last 30 days, as a spreadsheet
                  </span>
                </span>
                <button
                  className="outline-btn"
                  type="button"
                  disabled={exporting.loading}
                  onClick={handleExport}
                >
                  {exporting.loading ? 'Exporting…' : 'Export'}
                </button>
              </div>
              {pageRow('Privacy policy', 'What BarMetric keeps and who sees it', () =>
                onOpen('privacy'),
              )}
            </div>
            <ErrorMsg>{exporting.message}</ErrorMsg>
          </section>

          <section aria-labelledby="help-title">
            <h2 id="help-title" className="group-title">
              Help
            </h2>
            <SupportForm token={token} email={profile?.email} />
          </section>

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
              <LogOut size={18} />
              Log out
            </button>
          </div>

          <section className="card danger" aria-labelledby="danger-title">
            <h2 id="danger-title" className="section-title">
              Danger zone
            </h2>
            <div className="row static">
              <span className="row-text">
                Deactivate or delete account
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
                    {!hasPassword && ` ${providerName(confirmWith)} asks you to confirm it's you.`}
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
          </section>
        </div>
      </div>
    </main>
  );
}
