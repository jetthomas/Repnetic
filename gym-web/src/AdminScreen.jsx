import { Fragment, useEffect, useState } from 'react';
import { getUsers, getStats, sendResetLink, reactivateUser, setRole } from './api';
import AdminActivity from './AdminActivity';
import AdminHealth from './AdminHealth';
import BarChart from './BarChart';
import AdminMarketing from './AdminMarketing';
import AdminNotices from './AdminNotices';
import DiscountCodes from './DiscountCodes';
import ExerciseLibrary from './ExerciseLibrary';
import Fold from './Fold';
import usePhone from './usePhone';
import ConfirmDialog from './ConfirmDialog';
import ErrorMsg from './ErrorMsg';
import MoreMenu from './MoreMenu';
import { displayName, initials } from './names';
import { userIdOf } from './outbox';
import { keep, readKept } from './phoneStore';
import perDay, { busiest, chartTop, lastDays, total } from './perDay';
import SegmentedNav from './SegmentedNav';
import Skeleton, { SkeletonRows } from './Skeleton';
import useBackView from './useBackView';
import useLoad from './useLoad';
import { addDays, dayMonth } from './week';
import { LOCALE, t } from './text';
import rich from './rich';

const TABS = [
  { value: 'overview', label: t('adminScreen.overview') },
  { value: 'members', label: t('adminScreen.members') },
  { value: 'exercises', label: t('adminScreen.exercises') },
  { value: 'activity', label: t('adminScreen.activity') },
];

// One role each (KAN-28): what each is called in a sentence, on its badge, and in the ⋯ menu
const ROLES = {
  admin: {
    a: t('adminScreen.anAdmin'),
    label: t('adminScreen.admin'),
    make: t('adminScreen.makeAdmin'),
  },
  pt: { a: t('adminScreen.aPt'), label: t('adminScreen.pt'), make: t('adminScreen.makePt') },
  member: {
    a: t('adminScreen.aMember'),
    label: t('adminScreen.member'),
    make: t('adminScreen.makeMember'),
  },
};
const roleOf = (u) => (u.isAdmin ? 'admin' : u.isCoach ? 'pt' : 'member');

const DAY = 24 * 60 * 60 * 1000;
const within = (iso, days) => iso != null && Date.now() - new Date(iso) < days * DAY;

// Who Needs attention lists: lots of failed logins this week, an admin with no second factor, and
// an account still never signed in to two weeks after it was made
const failing = (u) => u.active && u.failedLast7d >= 5;
const unguarded = (u) => u.active && u.isAdmin && !u.totpEnabled;
const idle = (u) => u.active && !u.lastLogin && u.createdAt != null && !within(u.createdAt, 14);
const needsAttention = (u) => failing(u) || unguarded(u) || idle(u);

// The Members tab's filter chips: [value, label, who it shows]
const FILTERS = [
  ['all', t('adminScreen.all'), () => true],
  ['admins', t('adminScreen.admins'), (u) => u.isAdmin],
  ['attention', t('adminScreen.needsAttention'), needsAttention],
  ['inactive', t('adminScreen.deactivated'), (u) => !u.active],
];

// A figure's change since the admin last opened this page: green + for more, red − for fewer.
// Nothing when it's the same, or the first time, with nothing to compare against
function since(now, then) {
  if (now == null || then == null || now === then) return null;
  const n = Math.abs(now - then);
  const more = now > then;
  return {
    up: more,
    text: `${more ? '+' : '−'}${n}`,
    says: more
      ? t('adminScreen.moreSinceYouLastLooked', { number: n })
      : t('adminScreen.fewerSinceYouLastLooked', { number: n }),
  };
}

// "12% more than before"; nothing when there's no before to compare with
function trend(now, before) {
  if (now == null || !before) return null;
  const pct = Math.round((Math.abs(now - before) / before) * 100);
  return now >= before
    ? t('adminScreen.moreThanBefore', { percent: pct })
    : t('adminScreen.fewerThanBefore', { percent: pct });
}

// On, Off, or a warning for an admin who has no second factor
function TwoFactor({ user }) {
  if (user.totpEnabled) return <span className="tfa on">{t('adminScreen.n2faOn')}</span>;
  if (user.isAdmin && user.active)
    return (
      <span className="tfa warn" title={t('adminScreen.adminsShouldTurnOnTwo')}>
        {rich('adminScreen.n2faOffRecommendedForAdmins', [<span className="visually-hidden" />])}
      </span>
    );
  return <span className="tfa">{t('adminScreen.n2faOff')}</span>;
}

export default function AdminScreen({ token, lastLogin, failedSince }) {
  const [rowError, setRowError] = useState(null); // { userId, message }
  const [sentTo, setSentTo] = useState(null); // userId once their reset link is emailed
  const [sendingTo, setSendingTo] = useState(null); // userId while a reset link is being sent
  const [savingId, setSavingId] = useState(null); // userId while their role or active flag is being saved
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState('all'); // one of FILTERS
  const [announce, setAnnounce] = useState('');
  const [confirming, setConfirming] = useState(null); // { user, kind: 'role' | 'reactivate' | 'reset', role? } awaiting a yes
  const [view, openView, closeView] = useBackView('admin', 'overview'); // one of TABS
  const phone = usePhone(); // the Overview's parts fold away on a phone
  const [chartKind, setChartKind] = useState('login'); // the phone's one chart: logins or workouts
  // undefined = still loading; setUsers updates a row after a change, without loading them all again
  const {
    data: users,
    error,
    setData: setUsers,
  } = useLoad(() => getUsers(token), [token], 'users');
  // 60 days: the last 30 for the figures, and the 30 before them to compare workouts with. Without
  // them the figures just show "–", so a failure is left out
  const span = lastDays(60);
  const month = lastDays(30);
  const fortnight = lastDays(14);
  const { data: stats, error: statsError } = useLoad(
    () => getStats(token, span.from, span.to),
    [token, span.from, span.to],
    `stats-${span.from}-${span.to}`,
  );
  const accounts = users?.length;
  const active = users?.filter((u) => u.active).length;
  // The counts when this admin last opened the page, on this device: read once, as it opens
  const seenKey = `admin-seen-${userIdOf(token)}`;
  const [seen] = useState(() => readKept(seenKey));
  // And remembered for next time, so a change shows until the page is opened (or refreshed) again
  useEffect(() => {
    if (accounts != null) keep(seenKey, { accounts, active });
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
  function pendingChange({ user, kind, role }) {
    const name = displayName(user);
    if (kind === 'reset')
      return {
        title: t('adminScreen.emailAResetLink', { name }),
        // The link turns 2FA off, so whoever reads that inbox gets in: check it's really them asking
        body: t('adminScreen.wellEmailALinkTo', { email: user.email }),
        confirmLabel: t('adminScreen.sendEmail'),
        run: () => handleReset(user.id),
      };
    if (kind === 'reactivate')
      return {
        title: t('adminScreen.reactivate', { name }),
        body: t('adminScreen.theyWillBeAbleTo'),
        confirmLabel: t('adminScreen.reactivate2'),
        run: () =>
          save(
            user,
            () => reactivateUser(token, user.id),
            { active: true },
            t('adminScreen.isActiveAgain', { name }),
          ),
      };
    const from = roleOf(user);
    // What changes for them, and for anyone who relied on the old role
    const lose = {
      admin: t('adminScreen.theyWillNoLongerSee'),
      pt: t('adminScreen.theirClientsLoseThemAs'),
      member: '',
    }[from];
    const gain = {
      admin: t('adminScreen.theyWillSeeEveryAccount'),
      pt: t('adminScreen.theyWillGetAClients'),
      member: t('adminScreen.theyWillHaveAMembers'),
    }[role];
    return {
      title: t('adminScreen.make', { name, role: ROLES[role].a }),
      body: gain + lose,
      confirmLabel: ROLES[role].make,
      // Red when someone loses something
      danger: from !== 'member',
      run: () =>
        save(
          user,
          () => setRole(token, user.id, role),
          { isAdmin: role === 'admin', isCoach: role === 'pt' },
          t('adminScreen.isNow', { name, role: ROLES[role].a }),
        ),
    };
  }

  // Opens the Members tab on one member, or on everyone who needs attention
  function seeMembers(member) {
    setQuery(member ? member.email : '');
    setFilter(member ? 'all' : 'attention');
    showTab('members');
  }

  // Tabs in history: Back from any of the others returns to Overview, then leaves Admin
  function showTab(next) {
    if (next === view) return;
    if (next === 'overview') closeView();
    else openView(next, { replace: view !== 'overview' });
  }

  // Reset links don't go to admins (the API refuses: the link turns 2FA off), so they get See member
  const fix = (u) =>
    u.isAdmin
      ? [
          t('adminScreen.seeMember'),
          () => seeMembers(u),
          t('adminScreen.see', { name: displayName(u) }),
        ]
      : [
          t('adminScreen.sendResetLink'),
          () => setConfirming({ user: u, kind: 'reset' }),
          t('adminScreen.sendResetLinkTo', { name: displayName(u) }),
        ];
  const idleOnes = users?.filter(idle) ?? [];
  const attention = users
    ? [
        ...users.filter(failing).map((u) => ({
          key: `failing-${u.id}`,
          user: u,
          title: t('adminScreen.hadFailedLoginsThisWeek', {
            name: displayName(u),
            n: u.failedLast7d,
          }),
          who: u.isAdmin
            ? t('adminScreen.anAdminAccountCheckIt')
            : t('adminScreen.theyMayBeLockedOut'),
          action: fix(u),
        })),
        ...users.filter(unguarded).map((u) => ({
          key: `unguarded-${u.id}`,
          user: u,
          title: u.isYou
            ? t('adminScreen.yourAdminAccountHasNo')
            : t('adminScreen.isAnAdminWithout2fa', { name: displayName(u) }),
          who: t('adminScreen.anyoneWithThePasswordCan'),
          action: [
            t('adminScreen.seeMember'),
            () => seeMembers(u),
            t('adminScreen.see', { name: displayName(u) }),
          ],
        })),
        ...(idleOnes.length > 0
          ? [
              {
                key: 'idle',
                title: t('adminScreen.neverSignedIn', { count: idleOnes.length }),
                who: t('adminScreen.joinedOver2WeeksAgo'),
                action: [
                  t('adminScreen.seeThem'),
                  () => seeMembers(null),
                  t('adminScreen.seeWhoNeverSignedIn'),
                ],
              },
            ]
          : []),
      ]
    : [];

  // A figure's second line held on grey while the members load, so the tiles don't grow
  const waitNote = (
    <span className="skeleton-text" aria-hidden="true">
      {t('adminScreen.n0NewThisWeek')}
    </span>
  );
  const count = (kind, from, to) => stats && total(perDay(stats, kind, from, to));
  const workouts = count('workout', month.from, month.to);
  const figures = [
    [
      t('adminScreen.members'),
      accounts,
      since(accounts, seen?.accounts),
      users
        ? t('adminScreen.newThisWeek', {
            count: users.filter((u) => within(u.createdAt, 7)).length,
          })
        : waitNote,
    ],
    [
      t('adminScreen.active'),
      active,
      since(active, seen?.active),
      users
        ? t('adminScreen.signedInThisWeek', {
            count: users.filter((u) => within(u.lastLogin, 7)).length,
          })
        : waitNote,
    ],
    [
      t('adminScreen.workoutsLast30Days'),
      workouts,
      null,
      trend(workouts, count('workout', span.from, addDays(month.from, -1))),
    ],
    [
      t('adminScreen.failedLoginsLast30Days'),
      count('login_failed', month.from, month.to),
      null,
      null,
    ],
  ];
  // While the stats load, empty charts with their totals on grey (.waiting) hold their place
  const charts =
    stats || !statsError
      ? [
          {
            title: t('adminScreen.loginsPerDay'),
            data: perDay(stats ?? [], 'login', fortnight.from, fortnight.to),
          },
          {
            title: t('adminScreen.workoutsPerDay'),
            data: perDay(stats ?? [], 'workout', fortnight.from, fortnight.to),
          },
        ]
      : [];
  const chartMax = chartTop(charts);

  // The Overview's parts, one under another; on a phone each in its own fold
  const attentionBody = (
    <>
      <ErrorMsg>{error}</ErrorMsg>
      {users === undefined && !error && (
        <>
          <span className="visually-hidden" role="status">
            {t('adminScreen.loading')}
          </span>
          <SkeletonRows
            rows={1}
            end={<span className="outline-btn">{t('adminScreen.sendResetLink')}</span>}
          />
        </>
      )}
      {users && attention.length === 0 && (
        <p className="row-sub">{t('adminScreen.nothingNeedsYouRightNow')}</p>
      )}
      {attention.length > 0 && (
        <ul className="list">
          {attention.map(({ key, user, title, who, action: [label, run, aria] }) => (
            <li className="row" key={key}>
              <span className="row-text">
                {title}
                <span className="row-sub">{who}</span>
                {user && sentTo === user.id && (
                  <span className="row-sub" role="status">
                    {t('adminScreen.resetLinkEmailedToIt', { email: user.email })}
                  </span>
                )}
                {user && rowError?.userId === user.id && (
                  <span className="msg error row-error" role="alert">
                    {rowError.message}
                  </span>
                )}
              </span>
              <button
                className="outline-btn"
                type="button"
                aria-label={aria}
                disabled={user != null && sendingTo === user.id}
                onClick={run}
              >
                {user != null && sendingTo === user.id ? t('adminScreen.sending') : label}
              </button>
            </li>
          ))}
        </ul>
      )}
    </>
  );
  const figureList = (
    <dl className="stat-grid admin-figures">
      {figures.map(([label, value, change, note]) => (
        <div key={label} className="stat">
          <dt>{label}</dt>
          <dd>
            {value ?? '–'}
            {change && (
              <span className={`stat-change ${change.up ? 'up' : 'down'}`} title={change.says}>
                {change.text}
                <span className="visually-hidden"> ({change.says})</span>
              </span>
            )}
          </dd>
          {note && <dd className="stat-note">{note}</dd>}
        </div>
      ))}
    </dl>
  );
  const kindAt = chartKind === 'login' ? 0 : 1;
  const chart = ({ title, data }) => {
    return (
      <BarChart
        key={title}
        title={title}
        data={data}
        max={chartMax}
        total={total(data)}
        totalLabel="in 14 days"
        summary={busiest(data)}
      />
    );
  };

  const q = query.trim().toLowerCase();
  const picks = FILTERS.find(([value]) => value === filter)[2];
  const shown = users?.filter(
    (u) => picks(u) && `${displayName(u)} ${u.email}`.toLowerCase().includes(q),
  );
  const change = confirming && pendingChange(confirming);

  return (
    <main className="admin-content">
      <p role="status" className="visually-hidden">
        {announce}
      </p>
      <div className="page-head">
        <h1 className="page-title">{t('adminScreen.admin')}</h1>
      </div>
      {lastLogin && (
        <p className="hint last-login" role="status">
          {failedSince > 0
            ? t('adminScreen.lastLoggedInFailedSince', {
                when: new Date(lastLogin).toLocaleString(LOCALE, {
                  weekday: 'short',
                  day: 'numeric',
                  month: 'short',
                  hour: 'numeric',
                  minute: '2-digit',
                }),
                n: failedSince,
              })
            : t('adminScreen.lastLoggedIn', {
                when: new Date(lastLogin).toLocaleString(LOCALE, {
                  weekday: 'short',
                  day: 'numeric',
                  month: 'short',
                  hour: 'numeric',
                  minute: '2-digit',
                }),
              })}
        </p>
      )}
      <SegmentedNav
        label={t('adminScreen.adminSections')}
        sections
        className="admin-tabs"
        items={TABS}
        value={view}
        onChange={showTab}
      />

      {view === 'overview' && phone && (
        <>
          <Fold
            name="admin-attention"
            title={t('adminScreen.needsAttention')}
            hero
            open
            note={
              users && (
                <span className={attention.length ? 'fold-chip' : 'fold-note'}>
                  {attention.length
                    ? t('adminScreen.toSortOut', { count: attention.length })
                    : t('adminScreen.allClear')}
                </span>
              )
            }
          >
            {attentionBody}
          </Fold>
          <Fold
            name="admin-figures"
            title={t('adminScreen.figures')}
            open
            note={
              accounts != null && (
                <span className="fold-note">{t('adminScreen.members2', { accounts })}</span>
              )
            }
          >
            {figureList}
          </Fold>
          {charts.length > 0 && (
            <Fold
              name="admin-activity"
              title={t('adminScreen.activity')}
              note={
                <span className={stats ? 'fold-note' : 'fold-note waiting'}>
                  {chartKind === 'login'
                    ? t('adminScreen.logins', { total: total(charts[kindAt].data) })
                    : t('adminScreen.workouts', { total: total(charts[kindAt].data) })}
                </span>
              }
            >
              <SegmentedNav
                label={t('adminScreen.chart')}
                sections
                className="fold-switch"
                items={[
                  { value: 'login', label: t('adminScreen.logins2') },
                  { value: 'workout', label: t('adminScreen.workouts2') },
                ]}
                value={chartKind}
                onChange={setChartKind}
              />
              <div className={stats ? undefined : 'waiting'}>{chart(charts[kindAt])}</div>
            </Fold>
          )}
          <AdminHealth token={token} phone />
          <DiscountCodes token={token} />
          <AdminMarketing token={token} />
          <AdminNotices token={token} />
        </>
      )}

      {view === 'overview' && !phone && (
        <>
          <section className="card hero attention" aria-labelledby="attention-title">
            <h2 id="attention-title" className="card-title">
              {t('adminScreen.needsAttention')}
            </h2>
            {attentionBody}
          </section>

          {figureList}

          <div className={stats ? 'chart-grid' : 'chart-grid waiting'}>{charts.map(chart)}</div>

          <AdminHealth token={token} />
          <DiscountCodes token={token} />
          <AdminMarketing token={token} />
          <AdminNotices token={token} />
        </>
      )}

      {view === 'members' && (
        // No heading: the open Members tab just above already says it
        <section className="admin-members" aria-label={t('adminScreen.members')}>
          <div className="section-head">
            <input
              className="admin-search"
              type="search"
              placeholder={t('adminScreen.searchByNameOrEmail')}
              aria-label={t('adminScreen.searchMembers')}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>
          <div className="chips admin-filters" role="group" aria-label={t('adminScreen.show')}>
            {FILTERS.map(([value, label, test]) => (
              <button
                key={value}
                className="chip"
                type="button"
                aria-pressed={filter === value}
                onClick={() => setFilter(value)}
              >
                {label}
                {users && <span className="chip-count">{users.filter(test).length}</span>}
              </button>
            ))}
          </div>

          <ErrorMsg>{error}</ErrorMsg>
          {users === undefined && !error && <Skeleton lines={4} />}
          {users?.length === 0 && <p className="msg">{t('adminScreen.noMembersYet')}</p>}
          {users?.length > 0 && shown.length === 0 && (
            <p className="msg">{t('adminScreen.noMatches')}</p>
          )}

          {shown?.length > 0 && (
            // On a phone each row stacks into a block of its own (index.css), hiding nothing
            <div className="table-wrap">
              <table className="user-table">
                <thead>
                  <tr>
                    <th scope="col">{t('adminScreen.member')}</th>
                    <th scope="col">{t('adminScreen.access')}</th>
                    <th scope="col">{t('adminScreen.lastLogin')}</th>
                    <th scope="col" className="num">
                      {t('adminScreen.logins2')}
                    </th>
                    <th scope="col" className="num">
                      {t('adminScreen.workouts2')}
                    </th>
                    <th scope="col" className="actions">
                      <span className="visually-hidden">{t('adminScreen.actions')}</span>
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
                                {u.isYou && <span className="you">{t('adminScreen.you')}</span>}
                                {!u.active && (
                                  <span className="badge muted">
                                    {t('adminScreen.deactivated')}
                                  </span>
                                )}
                                {u.failedLast7d >= 5 && (
                                  <span className="badge danger">
                                    {t('adminScreen.failedLoginsThisWeek', {
                                      n: u.failedLast7d,
                                    })}
                                  </span>
                                )}
                              </div>
                              <div className="user-email">{u.email}</div>
                            </div>
                          </div>
                        </th>
                        <td>
                          <div className="access-cell">
                            <span className="badge muted">{ROLES[roleOf(u)].label}</span>
                            <TwoFactor user={u} />
                          </div>
                        </td>
                        <td>
                          {u.lastLogin ? (
                            <>
                              <span className="cell-unit">{t('adminScreen.lastLogin')} </span>
                              {dayMonth(u.lastLogin)}
                            </>
                          ) : (
                            t('adminScreen.neverLoggedIn')
                          )}
                        </td>
                        {/* The words show only on a phone, where the rows stack with no column titles */}
                        <td className="num">
                          {u.logins ?? 0}
                          <span className="cell-unit">
                            {t('adminScreen.logins3', { n: u.logins })}
                          </span>
                        </td>
                        <td className="num">
                          {u.workouts ?? 0}
                          <span className="cell-unit">
                            {t('adminScreen.workouts3', { n: u.workouts })}
                          </span>
                        </td>
                        <td className="actions">
                          {savingId === u.id || sendingTo === u.id ? (
                            <span className="hint">{t('adminScreen.saving')}</span>
                          ) : (
                            !u.isYou && (
                              <MoreMenu
                                name={displayName(u)}
                                actions={
                                  u.active
                                    ? [
                                        // The two roles they don't have; red when they'd lose one
                                        ...Object.keys(ROLES)
                                          .filter((r) => r !== roleOf(u))
                                          .map((r) => [
                                            ROLES[r].make,
                                            () => setConfirming({ user: u, kind: 'role', role: r }),
                                            roleOf(u) !== 'member',
                                          ]),
                                        !u.isAdmin && [
                                          t('adminScreen.sendResetLink'),
                                          () => setConfirming({ user: u, kind: 'reset' }),
                                        ],
                                      ]
                                    : [
                                        [
                                          t('adminScreen.reactivate2'),
                                          () => setConfirming({ user: u, kind: 'reactivate' }),
                                        ],
                                      ]
                                }
                              />
                            )
                          )}
                        </td>
                      </tr>
                      {(sentTo === u.id || rowError?.userId === u.id) && (
                        <tr className="detail-row">
                          <td colSpan={6}>
                            {sentTo === u.id && (
                              <p className="hint" role="status">
                                {t('adminScreen.resetLinkEmailedToIt', { email: u.email })}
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
      )}

      {view === 'exercises' && <ExerciseLibrary token={token} />}
      {view === 'activity' && <AdminActivity token={token} />}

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
