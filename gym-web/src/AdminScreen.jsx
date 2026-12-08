import { Fragment, useEffect, useState } from 'react';
import { getUsers, getStats, sendResetLink, reactivateUser, setAdmin } from './api';
import AdminActivity from './AdminActivity';
import ExerciseLibrary from './ExerciseLibrary';
import ConfirmDialog from './ConfirmDialog';
import ErrorMsg from './ErrorMsg';
import { displayName, initials } from './names';
import { userIdOf } from './outbox';
import { lastDays, loginCharts, total } from './perDay';
import Skeleton from './Skeleton';
import useLoad from './useLoad';

// A tile's change since the admin last opened this page: green + for more, red − for fewer.
// Nothing when it's the same, or the first time, with nothing to compare against
function since(now, then) {
  if (now == null || then == null || now === then) return null;
  const n = Math.abs(now - then);
  const more = now > then;
  return {
    up: more,
    text: `${more ? '+' : '−'}${n}`,
    says: `${n} ${more ? 'more' : 'fewer'} since you last looked`,
  };
}

// On, Off, or a warning for an admin who has no second factor
function TwoFactor({ user }) {
  if (user.totpEnabled) return <span className="tfa on">2FA On</span>;
  if (user.isAdmin && user.active)
    return (
      <span className="tfa warn" title="Admins should turn on two-factor">
        2FA Off
        <span className="visually-hidden"> (recommended for admins)</span>
      </span>
    );
  return <span className="tfa">2FA Off</span>;
}

export default function AdminScreen({ token, lastLogin, failedSince }) {
  const [rowError, setRowError] = useState(null); // { userId, message }
  const [sentTo, setSentTo] = useState(null); // userId once their reset link is emailed
  const [sendingTo, setSendingTo] = useState(null); // userId while a reset link is being sent
  const [savingId, setSavingId] = useState(null); // userId while their role or active flag is being saved
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState('all'); // 'all', 'active' or 'inactive'
  const [announce, setAnnounce] = useState('');
  const [confirming, setConfirming] = useState(null); // { user, kind: 'role' | 'reactivate' | 'reset' } awaiting a yes
  const [view, setView] = useState('users'); // 'users' or 'activity'
  // undefined = still loading; setUsers updates a row after a change, without loading them all again
  const {
    data: users,
    error,
    setData: setUsers,
  } = useLoad(() => getUsers(token), [token], 'users');
  // The tiles' last 30 days. Without them the tiles just show "–", so a failure is left out
  const month = lastDays(30);
  const { data: stats } = useLoad(
    () => getStats(token, month.from, month.to),
    [token, month.from, month.to],
    `stats-${month.from}-${month.to}`,
  );
  const accounts = users?.length;
  const active = users?.filter((u) => u.active).length;
  // The counts when this admin last opened the page, on this device: read once, as it opens
  const seenKey = `admin-seen-${userIdOf(token)}`;
  const [seen] = useState(() => JSON.parse(localStorage.getItem(seenKey)));
  // And remembered for next time, so a change shows until the page is opened (or refreshed) again
  useEffect(() => {
    if (accounts != null) localStorage.setItem(seenKey, JSON.stringify({ accounts, active }));
  }, [seenKey, accounts, active]);

  // One row's change: `setBusy` marks the row while `call` runs, and a failure shows on the row
  async function onRow(userId, setBusy, call) {
    setRowError(null);
    setBusy(userId);
    await call().catch((err) => setRowError({ userId, message: err.message }));
    setBusy(null);
  }

  function handleReset(userId) {
    setSentTo(null);
    onRow(userId, setSendingTo, () => sendResetLink(token, userId).then(() => setSentTo(userId)));
  }

  // Runs a confirmed change, then updates that user's row and tells screen readers
  function save(user, call, patch, message) {
    onRow(user.id, setSavingId, async () => {
      await call();
      setUsers((list) => list.map((u) => (u.id === user.id ? { ...u, ...patch } : u)));
      setAnnounce(message);
    });
  }

  // What the confirm dialog says and does for the change that's waiting
  function pendingChange({ user, kind }) {
    const name = displayName(user);
    if (kind === 'reset')
      return {
        title: `Email ${name} a reset link?`,
        // The link turns 2FA off, so whoever reads that inbox gets in: check it's really them asking
        body: `We'll email ${user.email} a link to choose a new password. It also turns off their two-factor, so only send it once you're sure it's really them asking.`,
        confirmLabel: 'Send email',
        run: () => handleReset(user.id),
      };
    if (kind === 'reactivate')
      return {
        title: `Reactivate ${name}?`,
        body: "They will be able to log in again, and we'll email them to say so.",
        confirmLabel: 'Reactivate',
        run: () =>
          save(
            user,
            () => reactivateUser(token, user.id),
            { active: true },
            `${name} is active again`,
          ),
      };
    return {
      title: user.isAdmin ? `Remove admin from ${name}?` : `Make ${name} an admin?`,
      body: user.isAdmin
        ? 'They will no longer see every account or send reset links.'
        : 'They will see every account and can send reset links.',
      confirmLabel: user.isAdmin ? 'Remove admin' : 'Make admin',
      danger: user.isAdmin,
      run: () =>
        save(
          user,
          () => setAdmin(token, user.id, !user.isAdmin),
          { isAdmin: !user.isAdmin },
          `${name} is ${user.isAdmin ? 'no longer' : 'now'} an admin`,
        ),
    };
  }

  const q = query.trim().toLowerCase();
  const shown = users?.filter(
    (u) =>
      (status === 'all' || u.active === (status === 'active')) &&
      `${displayName(u)} ${u.email}`.toLowerCase().includes(q),
  );
  const [logins, failed] = stats ? loginCharts(stats, month) : [];
  const tiles = [
    ['Accounts', accounts, since(accounts, seen?.accounts)],
    ['Active', active, since(active, seen?.active)],
    ['Logins, last 30 days', logins && total(logins.data)],
    ['Failed logins, last 30 days', failed && total(failed.data)],
  ];
  const change = confirming && pendingChange(confirming);

  return (
    <main className="admin-content">
      <p role="status" className="visually-hidden">
        {announce}
      </p>
      {view === 'activity' ? (
        <AdminActivity token={token} onBack={() => setView('users')} />
      ) : (
        <>
          <div className="page-head">
            <div>
              <h1 className="page-title">Admin</h1>
              <p className="admin-subtitle">Manage people, access, and your exercise library.</p>
            </div>
            <button className="outline-btn" type="button" onClick={() => setView('activity')}>
              View activity
            </button>
          </div>
          {lastLogin && (
            <p className="hint last-login" role="status">
              Last logged in{' '}
              {new Date(lastLogin).toLocaleString(undefined, {
                weekday: 'short',
                day: 'numeric',
                month: 'short',
                hour: 'numeric',
                minute: '2-digit',
              })}
              .
              {failedSince > 0 &&
                ` ${failedSince} failed ${failedSince === 1 ? 'attempt' : 'attempts'} since then. If that wasn't you, change your password.`}
            </p>
          )}

          <dl className="stat-grid">
            {tiles.map(([label, value, change]) => (
              <div key={label} className="stat">
                <dt>{label}</dt>
                <dd>
                  {value ?? '–'}
                  {change && (
                    <span
                      className={`stat-change ${change.up ? 'up' : 'down'}`}
                      title={change.says}
                    >
                      {change.text}
                      <span className="visually-hidden"> ({change.says})</span>
                    </span>
                  )}
                </dd>
              </div>
            ))}
          </dl>

          <section aria-labelledby="users-title">
            <div className="section-head">
              <div>
                <h2 id="users-title" className="section-title">
                  Users
                </h2>
                {users && (
                  <p className="admin-subtitle">
                    {users.length} accounts · {users.filter((u) => u.active).length} active
                  </p>
                )}
              </div>
              <input
                className="admin-search"
                type="search"
                placeholder="Search by name or email"
                aria-label="Search users"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
              <select
                className="role-select status-filter"
                aria-label="Show users"
                value={status}
                onChange={(e) => setStatus(e.target.value)}
              >
                <option value="all">All users</option>
                <option value="active">Active</option>
                <option value="inactive">Deactivated</option>
              </select>
            </div>

            <ErrorMsg>{error}</ErrorMsg>
            {users === undefined && !error && <Skeleton lines={4} />}
            {users?.length === 0 && <p className="msg">No users yet</p>}
            {users?.length > 0 && shown.length === 0 && <p className="msg">No matches</p>}

            {shown?.length > 0 && (
              // On a phone each row stacks into a block of its own (index.css), hiding nothing
              <div className="table-wrap">
                <table className="user-table">
                  <thead>
                    <tr>
                      <th scope="col">User</th>
                      <th scope="col">Access</th>
                      <th scope="col">Activity</th>
                      <th scope="col" className="actions">
                        Actions
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {shown.map((u) => (
                      <Fragment key={u.id}>
                        <tr className={u.active ? '' : 'inactive'}>
                          <th scope="row">
                            <div className="user-cell">
                              <div
                                className={`avatar${u.active ? '' : ' inactive'}`}
                                aria-hidden="true"
                              >
                                {initials(u)}
                              </div>
                              <div>
                                <div className="user-name">
                                  {displayName(u)}
                                  {u.isYou && <span className="you">(you)</span>}
                                  {!u.active && <span className="badge muted">Deactivated</span>}
                                  {u.failedLast7d >= 5 && (
                                    <span className="badge danger">
                                      {u.failedLast7d} failed logins this week
                                    </span>
                                  )}
                                </div>
                                <div className="user-email">{u.email}</div>
                              </div>
                            </div>
                          </th>
                          <td>
                            <div className="access-cell">
                              {u.active ? (
                                <select
                                  className="role-select"
                                  aria-label={`Role for ${displayName(u)}`}
                                  value={u.isAdmin ? 'admin' : 'member'}
                                  onChange={() => setConfirming({ user: u, kind: 'role' })}
                                  disabled={savingId === u.id}
                                >
                                  <option value="admin">Admin</option>
                                  <option value="member">Member</option>
                                </select>
                              ) : (
                                <span className="role-select muted">
                                  {u.isAdmin ? 'Admin' : 'Member'}
                                </span>
                              )}
                              <TwoFactor user={u} />
                            </div>
                          </td>
                          <td>
                            {u.logins} {u.logins === 1 ? 'login' : 'logins'} · {u.workouts}{' '}
                            {u.workouts === 1 ? 'workout' : 'workouts'}
                            <div className="user-email">
                              {u.lastLogin
                                ? `Last login ${new Date(u.lastLogin).toLocaleDateString(
                                    undefined,
                                    {
                                      day: 'numeric',
                                      month: 'short',
                                    },
                                  )}`
                                : 'Never logged in'}
                            </div>
                          </td>
                          <td className="actions">
                            {u.active ? (
                              <button
                                aria-label={`Send reset link to ${displayName(u)}`}
                                className="outline-btn"
                                type="button"
                                onClick={() => setConfirming({ user: u, kind: 'reset' })}
                                // The API refuses admins: the link turns 2FA off
                                disabled={u.isAdmin || sendingTo === u.id}
                                title={u.isAdmin ? 'Admins use Forgot password instead' : undefined}
                              >
                                {sendingTo === u.id ? 'Sending…' : 'Send reset link'}
                              </button>
                            ) : (
                              <button
                                aria-label={`Reactivate ${displayName(u)}`}
                                className="outline-btn"
                                type="button"
                                onClick={() => setConfirming({ user: u, kind: 'reactivate' })}
                                disabled={savingId === u.id}
                              >
                                {savingId === u.id ? 'Reactivating…' : 'Reactivate'}
                              </button>
                            )}
                          </td>
                        </tr>
                        {(sentTo === u.id || rowError?.userId === u.id) && (
                          <tr className="detail-row">
                            <td colSpan={4}>
                              {sentTo === u.id && (
                                <p className="hint" role="status">
                                  Reset link emailed to {u.email}. It works once, for 15 minutes.
                                </p>
                              )}
                              {rowError?.userId === u.id && (
                                <p className="msg error row-error" role="alert">
                                  {rowError.message}
                                </p>
                              )}
                            </td>
                          </tr>
                        )}
                      </Fragment>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <ExerciseLibrary token={token} />
        </>
      )}

      {change && (
        <ConfirmDialog
          title={change.title}
          body={change.body}
          confirmLabel={change.confirmLabel}
          danger={change.danger}
          onConfirm={() => {
            setConfirming(null);
            change.run();
          }}
          onCancel={() => setConfirming(null)}
        />
      )}
    </main>
  );
}
