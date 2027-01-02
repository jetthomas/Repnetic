import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import LoginForm from './LoginForm';
import CreateAccountForm from './CreateAccountForm';
import ReactivateAccountForm from './ReactivateAccountForm';
import DraftAsk from './DraftAsk';
import { noteRead, startDraftSync, stopDraftSync, syncDraft } from './draftSync';
import ForgotPasswordForm from './ForgotPasswordForm';
import AccountScreen from './AccountScreen';
import AgeGate from './AgeGate';
import Brand from './Brand';
import CaloriesScreen from './CaloriesScreen';
import ExerciseLibrary from './ExerciseLibrary';
import { dropExport } from './exportJob';
import ExportNote from './ExportNote';
import HomeScreen from './HomeScreen';
import ImportCard from './ImportCard';
import NavBar from './NavBar';
import OfflineApp from './OfflineApp';
import { PrivacyPolicy, Terms } from './policies';
import { POLICY_VERSION } from './policyVersion';
import ProgressPage from './ProgressPage';
import PublicPage from './PublicPage';
import Reconnect from './Reconnect';
import ResetPasswordForm from './ResetPasswordForm';
import Skeleton from './Skeleton';
import ThemeButton from './ThemeButton';
import { confirmEmail, refresh, seeAnnouncement, setOnSessionExpired, verifyEmail } from './api';
import { forgetChats } from './messages';
import { forgetExercises } from './exerciseCache';
import { forgetFoods } from './foodCache';
import { endSession, flush, rememberUser, userIdOf } from './outbox';
import { forgetShape } from './pageShape';
import { forgetPush, resubscribe, tappedFrom } from './push';
import { confirmEmailHere, endOnServer, LOG_OUT_OWED } from './session';
import { forgetLoads } from './useLoad';
import usePageTitle from './usePageTitle';
import useProfile from './useProfile';
import useUnread from './useUnread';
import WhatsNew from './WhatsNew';
import Welcome from './Welcome';
import WorkoutScreen from './WorkoutScreen';
import { t } from './text';

// Downloaded when first opened, so the first visit is quicker. With no signal they still open: the
// service worker keeps every file of the build (sw.js)
const AdminScreen = lazy(() => import('./AdminScreen'));
const ClientsScreen = lazy(() => import('./ClientsScreen'));
const CoachScreen = lazy(() => import('./CoachScreen'));
const PrivacyGate = lazy(() => import('./PrivacyGate'));
const RecipesScreen = lazy(() => import('./RecipesScreen'));

// Each page's name in the browser's tab. Any other page shows the dashboard. '/privacy', '/terms',
// '/tools' and '/unsubscribe' name themselves
const TITLES = {
  login: t('app.logIn'),
  create: t('app.createAccount'),
  forgot: t('app.forgotPassword'),
  reset: t('app.newPassword'),
  reactivate: t('app.reactivateAccount'),
  workout: t('app.workout'),
  calories: t('app.calories'),
  recipes: t('app.recipes'),
  progress: t('app.progress'),
  account: t('app.account'),
  exercises: t('app.myExercises'),
  import: t('app.importWorkouts'),
  clients: t('app.clients'),
  coach: t('app.pt'),
  admin: t('app.admin'),
  privacy: t('app.privacyPolicy'),
  terms: t('app.terms'),
};
const SIGNED_OUT = ['login', 'create', 'forgot', 'reset', 'reactivate'];

export default function App() {
  // Who is signed in, as the API's login answer has it: { accessToken, isAdmin, twoFactor,
  // lastLogin, failedSince }. null = signed out
  const [session, setSession] = useState(null);
  const token = session?.accessToken ?? null;
  // A new token for the same session (refreshed, or after a password change). Not once logged
  // out: a refresh that answers late mustn't sign the member back in
  const setToken = (accessToken) => setSession((s) => s && { ...s, accessToken });
  // Links from emails open the app as /#reset=<token>, /#verify=<token> or /#email=<token>.
  // The part after # is never sent to the server, so it stays out of access logs
  const [link] = useState(() => new URLSearchParams(window.location.hash.slice(1)));
  // A reload of the new-password form keeps its link (this tab only, and only on that page), as the
  // address bar has lost it (below)
  const resetToken =
    link.get('reset') ??
    (window.history.state?.page === 'reset' ? sessionStorage.getItem('reset') : null);
  const verifyToken = link.get('verify');
  // A new email address's link. Only the member who asked for it can use it, so it waits for a log in
  // unless they stayed logged in here. Like a reset link it never opens the app: the login form is where
  // its notice shows, and logging in after it loads the new address
  const emailToken = link.get('email');
  const [emailWaits, setEmailWaits] = useState(!!emailToken);
  // Someone who signed up in the phone app is sent back to it after an email's link, by its own link
  const appLink =
    /iPhone|Android/.test(navigator.userAgent) && !!(resetToken || verifyToken || emailToken);
  // Stripe sends members back to /?membership=done (paid) or /?membership=cancelled
  const [membership] = useState(() =>
    new URLSearchParams(window.location.search).get('membership'),
  );
  // A notification that was tapped (tappedFrom): { id, page } of its chat, until that's closed or left,
  // or a reminder's page. With the app closed the service worker opens it at /?chat=9&page=coach
  const [openedBy] = useState(() =>
    tappedFrom(Object.fromEntries(new URLSearchParams(window.location.search))),
  );
  const [tapped, setTapped] = useState(openedBy);
  // A refresh keeps history.state (set by go() below), so it reopens the page the member was on.
  // Otherwise 'home': on the website a signed-out visitor gets the Welcome page there. The
  // email links whose notice shows on the login form open on Log in
  const [page, setPage] = useState(
    resetToken
      ? 'reset'
      : membership
        ? 'account'
        : (tapped?.page ??
          window.history.state?.page ??
          (verifyToken || emailToken ? 'login' : 'home')),
  );
  const {
    profile,
    setProfile,
    known,
    opening,
    coach,
    loadCoach,
    ptChanged,
    coachChanged,
    forget: forgetProfile,
  } = useProfile(token, membership);
  // Repnetic Plus: paid, or an admin. The server checks it again on every Plus request
  // undefined on a first visit until the profile loads: neither Plus nor not, so a page holds its
  // place instead of flashing the Upgrade to Plus card at a member who has it
  const plus = known?.plus;
  // Has a PT, or messages from one they had
  const ptTab = known?.hasPt || known?.pastPt;
  const [email, setEmail] = useState('');
  const [notice, setNotice] = useState('');
  // True until the "Stay logged in" cookie has been tried, so the login form doesn't flash.
  // A reset link skips the cookie (see below), so there's nothing to wait for
  const [checking, setChecking] = useState(!resetToken);
  const [visit, setVisit] = useState(0);
  const [unread, markRead] = useUnread(token, !!(known?.isCoach || ptTab));
  // Opened with no signal by a member who stayed logged in: only the workout and calories screens,
  // saving to this phone
  const [offline, setOffline] = useState(false);
  const [serverDown, setServerDown] = useState(false); // why: not the signal but the server
  const [offlineDone, setOfflineDone] = useState(false);
  const [offlineTab, setOfflineTab] = useState('workout'); // or 'calories', its other tab
  // Whose workout offline mode holds: the cookie that signs in again may be someone else's
  const offlineOwner = useRef(null);
  // Who is signed in, for logOut: a ref, as the session-expired handler keeps the first render's logOut
  const member = useRef(null);
  useEffect(() => {
    if (token) member.current = userIdOf(token);
  }, [token]);
  usePageTitle(
    window.location.pathname.length > 1
      ? null
      : token
        ? (!SIGNED_OUT.includes(page) && TITLES[page]) || t('app.dashboard')
        : page === 'home'
          ? t('app.workoutAndCalorieTracker')
          : TITLES[SIGNED_OUT.includes(page) ? page : 'login'],
  );

  // The Workout and Calories tabs: each on unless the member turned it off in Account. The
  // nav, the dashboard's cards and the pages themselves all read them
  const [tabs, setTabs] = useState(() => ({
    workout: localStorage.getItem('show-workout') !== '0',
    calories: localStorage.getItem('show-calories') !== '0',
  }));
  function showTab(tab, on) {
    setTabs((t) => ({ ...t, [tab]: on }));
    localStorage.setItem(`show-${tab}`, on ? '1' : '0');
  }

  // A refresh only works with a "Stay logged in" cookie, so remember who it was for offline mode
  function signedInWithCookie(r) {
    setSession(r);
    rememberUser(r.accessToken);
  }

  // An email link pasted into a tab already on Repnetic only changes the part after #, which
  // doesn't reload the page, so the link above is never read. Reload to read it
  useEffect(() => {
    const onHash = () =>
      /[#&](reset|verify|email)=/.test(window.location.hash) && window.location.reload();
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  useEffect(() => {
    // Drop #reset=... / #verify=... right away so the token doesn't stay in the address bar or history
    if (resetToken) sessionStorage.setItem('reset', resetToken);
    if (
      resetToken ||
      verifyToken ||
      emailToken ||
      membership ||
      /[?&](chat|remind)=/.test(window.location.search)
    )
      // A tapped notification's page stays open at a refresh; what it was about is opened only once
      window.history.replaceState(
        resetToken ? { page: 'reset' } : openedBy && { page: openedBy.page },
        '',
        window.location.pathname,
      );
    if (verifyToken)
      verifyEmail(verifyToken)
        .then(() => setNotice(t('app.emailConfirmedLogInTo')))
        .catch((err) => setNotice(err.message));
    // A reset link is for whoever it was emailed to, who may not be the member who stayed logged in
    // on this phone: it opens the reset form, not their dashboard. Saving the new password signs
    // out every session of that account anyway
    if (localStorage.getItem(LOG_OUT_OWED))
      endOnServer().finally(() => {
        if (emailToken) setNotice(t('app.logInToChangeEmail'));
        setChecking(false);
      });
    else if (emailToken)
      confirmEmailHere(emailToken)
        .then(() => {
          setEmailWaits(false);
          setNotice(t('app.emailChangedLogInTo'));
        })
        .catch((err) => {
          // 401: nobody stayed logged in here. Anything the API says about the link itself ends it
          if (err.status === 400 || err.status === 409) setEmailWaits(false);
          setNotice(err.status === 401 ? t('app.logInToChangeEmail') : err.message);
        })
        .finally(() => setChecking(false));
    else if (!resetToken)
      refresh()
        .then(signedInWithCookie)
        .catch((err) => {
          // No status = no signal; 500 and up = the server (or its tunnel) is down. Either
          // way the cookie may still be good, and the workout can be saved on the phone
          if ((!err.status || err.status >= 500) && userIdOf(null)) {
            offlineOwner.current = userIdOf(null);
            setServerDown(err.status >= 500);
            setOffline(true);
          }
          // No cookie, or it expired: show the login form
          else if (err.status === 401) {
            rememberUser(null);
            forgetPush();
          }
        })
        .finally(() => setChecking(false));
    // When the 1-hour token runs out mid-session, try the cookie before signing out. The request that
    // found out is sent again with the new token (request in api.js)
    setOnSessionExpired(async (old) => {
      const who = userIdOf(old);
      // Logged out meanwhile (or someone else logged in): nothing to renew
      if (member.current !== who) return null;
      let fresh = null;
      try {
        fresh = (await refresh()).accessToken;
      } catch (err) {
        // Only a 401 means the cookie is dead. No signal or a server error: stay signed in, and the
        // next request tries again, so weak gym signal can't throw a member out mid-workout
        if (err.status !== 401) throw err;
      }
      if (member.current !== who) return null;
      // The cookie may be another member's, logged in on another tab: never send this one's data as them
      if (fresh && userIdOf(fresh) === who) {
        setToken(fresh);
        return fresh;
      }
      // logOut only uses refs, setters and what's saved here, so this first render's copy is safe to keep
      logOut();
      setNotice(t('app.yourSessionExpiredLogIn'));
      return null;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- logOut, as said above
  }, [resetToken, verifyToken, emailToken, membership, openedBy]);
  // A log out made with no signal reaches the server as soon as there is some
  useEffect(() => {
    const onOnline = () => localStorage.getItem(LOG_OUT_OWED) && endOnServer();
    window.addEventListener('online', onOnline);
    return () => window.removeEventListener('online', onOnline);
  }, []);
  // Offline mode: sign in properly as soon as there's signal again (RetryIn, below)
  const signInAgain = () =>
    refresh()
      .then((r) => {
        // Another member's cookie (signed in on another tab meanwhile): close this one's offline
        // screens in the same render, so their workout is never saved as the new member's
        if (userIdOf(r.accessToken) !== offlineOwner.current) setOffline(false);
        signedInWithCookie(r);
      })
      .catch((err) => setServerDown(err.status >= 500));

  // Offline mode's Calories tab once signed in again: the whole page, with the day and the target.
  // Foods added since signing in missed that upload, so send them now
  function openCalories() {
    flush(token);
    setPage('calories');
    setOffline(false);
  }

  // The phone's back gesture goes to the previous page instead of closing the app
  useEffect(() => {
    const onBack = (e) => {
      const next = e.state?.page ?? 'home';
      // Same page, another view in it (a workout back to History): the page keeps its place
      if (next === page) return;
      setTapped(null);
      setPage(next);
      setVisit((v) => v + 1);
    };
    window.addEventListener('popstate', onBack);
    return () => window.removeEventListener('popstate', onBack);
  }, [page]);

  // What's new closed: seen. If saving that fails it shows again next time, which is all that's lost
  const closeAnnouncement = () => {
    seeAnnouncement(token, profile.announcement.id).catch(() => {});
    setProfile((p) => ({ ...p, announcement: null }));
  };

  useEffect(() => {
    if (!visit || page !== 'home' || !token) return;
    loadCoach();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once a visit, not again when the token renews
  }, [visit]);
  // `from`: the page it was opened from, so a Back button can step back to it (Recipes, Account)
  function go(next) {
    const here = window.history.state;
    // The tab already open, at its top: tapping it again adds no step for Back to undo
    if (next === page && !here?.views) window.history.replaceState({ ...here, page }, '');
    else {
      // A page opened with nothing recorded (an email link's Log in) is written down, for Back
      if (!here?.page) window.history.replaceState({ ...here, page }, '');
      window.history.pushState({ page: next, from: page }, '');
    }
    window.scrollTo(0, 0);
    setTapped(null);
    setPage(next);
    setVisit((v) => v + 1);
  }

  // A notification tapped with the app open: public/sw.js sends what it's about here
  useEffect(() => {
    const onTap = (e) => {
      const about = tappedFrom(e.data);
      if (!about) return;
      go(about.page);
      setTapped(about);
    };
    navigator.serviceWorker?.addEventListener('message', onTap);
    return () => navigator.serviceWorker?.removeEventListener('message', onTap);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- go() reads only the page
  }, [page]);

  // Notifications on for this member here: signs this browser up again
  useEffect(() => {
    if (token) resubscribe(token).catch(() => {});
  }, [token]);

  useEffect(() => {
    if (!token) return;
    flush(token);
    const onOnline = () => flush(token);
    window.addEventListener('online', onOnline);
    return () => window.removeEventListener('online', onOnline);
  }, [token]);

  // The workout in progress on their other devices: as they log in, come back to the app, or change page
  useEffect(() => {
    if (!token) return stopDraftSync();
    return startDraftSync(token);
  }, [token]);
  useEffect(() => {
    if (page !== 'home') noteRead();
    syncDraft();
  }, [page]);

  function backToLogin(doneEmail, doneNotice = '') {
    if (doneEmail) setEmail(doneEmail);
    setNotice(doneNotice);
    sessionStorage.removeItem('reset');
    // Opened from Log in: step back to it, so Back afterwards doesn't reopen the form
    if (window.history.state?.from === 'login') {
      window.history.back();
      return;
    }
    setPage('login');
    window.scrollTo(0, 0);
    // Or a refresh reopens the form it was on (Welcome's Sign up, a reset link's), not Log in
    window.history.replaceState({ ...window.history.state, page: 'login' }, '');
  }

  // A form opened from Log in: a step in history, so Back returns to Log in
  function openPage(next, e) {
    setEmail(e);
    setNotice('');
    go(next);
  }

  function logOut() {
    // Their foods and exercise list, kept for offline mode, which needs "Stay logged in": logged
    // out, nothing reads them. Workouts and foods waiting to upload stay, for their next login.
    // Offline mode has no token: its member is the remembered one
    const me = member.current ?? userIdOf(null);
    member.current = null;
    setTapped(null);
    forgetPush();
    forgetChats();
    forgetFoods(me);
    forgetExercises(me);
    rememberUser(null);
    // The next member mustn't see this one's screens while theirs load
    forgetLoads();
    forgetShape();
    dropExport();
    forgetProfile();
    setSession(null);
    setPage('login');
    // Back online after a finished offline workout leaves offline mode set underneath
    endSession();
    setOffline(false);
    setOfflineDone(false);
    setOfflineTab('workout');
    // Or a refresh after logging out would open the next member on this one's page (Admin, say)
    window.history.replaceState({ page: 'login' }, '');
    window.scrollTo(0, 0);
  }

  function handleLogOut() {
    // Signed out here first, whatever happens to the call
    logOut();
    localStorage.setItem(LOG_OUT_OWED, '1');
    endOnServer(token);
  }

  // A page on its way, the first time it's opened
  const pageWaiting = (
    <main className="admin-content">
      <Skeleton cards={2} />
    </main>
  );

  // The page for `page` once signed in; a hidden tab, and the login and reset pages, show the dashboard
  function signedInPage() {
    // A page opened from the Account screen's rows, so the back gesture and its button return there,
    // or to the dashboard, which opens Progress too (`home`)
    const fromAccount = (title, children, home = false) => (
      <main className="admin-content">
        <button
          className="ghost-btn back-btn"
          type="button"
          // Back, when it came from there: a new step would bring this page back on the next Back
          onClick={() =>
            home || window.history.state?.from === 'account' ? window.history.back() : go('account')
          }
        >
          {home ? t('app.backToDashboard') : t('app.backToAccount')}
        </button>
        <div className="page-head">
          <h1 className="page-title">{title}</h1>
        </div>
        <Suspense fallback={<Skeleton cards={1} />}>{children}</Suspense>
      </main>
    );
    switch (page) {
      case 'admin':
        // The back gesture can reach an admin's page left in history by whoever logged out before
        if (session.isAdmin)
          return (
            <AdminScreen
              token={token}
              lastLogin={session.lastLogin}
              failedSince={session.failedSince}
            />
          );
        break;
      case 'account':
        return (
          <AccountScreen
            key={tapped?.weigh ? `weigh-${visit}` : 'account'}
            weigh={tapped?.weigh}
            token={token}
            isAdmin={session.isAdmin}
            has2fa={session.twoFactor}
            onTokenChanged={setToken}
            onOpen={go}
            tabs={tabs}
            onTabChanged={showTab}
            plus={plus}
            profile={profile}
            onProfileChanged={setProfile}
            onLogOut={handleLogOut}
            onSignedOut={(doneNotice = '') => {
              logOut();
              setNotice(doneNotice);
            }}
          />
        );
      case 'progress':
        return fromAccount(
          t('app.progress'),
          <ProgressPage
            token={token}
            plus={plus}
            tabs={tabs}
            onOpenWorkout={() => go('workout')}
          />,
          // Only Account and the dashboard open it, and the dashboard can be under another page's name
          // (login, right after logging in)
          (window.history.state?.from ?? 'account') !== 'account',
        );
      case 'exercises':
        return fromAccount(
          t('app.myExercises'),
          <ExerciseLibrary token={token} mine plus={plus} />,
        );
      case 'import':
        return fromAccount(t('app.importWorkouts'), <ImportCard token={token} />);
      case 'privacy':
        return fromAccount(t('app.privacyPolicy'), <PrivacyPolicy />);
      case 'terms':
        return fromAccount(t('app.terms'), <Terms />);
      case 'calories':
        if (tabs.calories)
          return <CaloriesScreen token={token} plus={plus} onOpenRecipes={() => go('recipes')} />;
        break;
      // Opened from Calories, so it goes with that tab. Its Back steps back to Calories, as the back
      // gesture does, rather than adding Calories to history again; a page with no `from` (left in
      // history by an older version) opens Calories instead
      case 'recipes':
        if (tabs.calories)
          return (
            <RecipesScreen
              token={token}
              plus={plus}
              onBack={() =>
                window.history.state?.from === 'calories' ? window.history.back() : go('calories')
              }
            />
          );
        break;
      case 'workout':
        if (tabs.workout)
          return <WorkoutScreen token={token} plus={plus} stays onDone={() => go('home')} />;
        break;
      // From the profile, so a page left in history by another account, or a link that ended, shows
      // the dashboard
      case 'clients':
        // Shown while the profile loads too, or a reload would flash the dashboard first
        if (!known || known.isCoach)
          return (
            <ClientsScreen
              key={visit}
              token={token}
              unread={unread}
              onRead={markRead}
              tapped={tapped?.id}
              onTapped={() => setTapped(null)}
            />
          );
        break;
      case 'coach':
        if (!known || ptTab)
          return (
            <CoachScreen
              token={token}
              unread={unread}
              onRead={markRead}
              onChanged={ptChanged}
              tapped={tapped?.id}
              onTapped={() => setTapped(null)}
            />
          );
        break;
    }
    return (
      <HomeScreen
        key={visit}
        token={token}
        showCalories={tabs.calories}
        showWorkout={tabs.workout}
        onOpenCalories={() => go('calories')}
        onOpenWorkout={() => go('workout')}
        onOpenProgress={() => go('progress')}
        plus={plus}
        ptInvites={profile?.ptInvites ?? 0}
        invites={coach?.invites}
        onCoachChanged={coachChanged}
      />
    );
  }

  // Any address but '/' needs no account (PublicPage.jsx)
  if (window.location.pathname !== '/') return <PublicPage path={window.location.pathname} />;

  // Trying the "Stay logged in" cookie takes up to 6 s on weak gym signal: the logo, not a blank screen
  const splash = (
    <main className="splash">
      <Brand />
    </main>
  );
  if (checking) return splash;

  // Signed in again: read from the tab showing now, not the one when the try began. A finished
  // workout goes on to the dashboard; mid-workout it stays, and Finish then goes there. On Calories,
  // OfflineCalories calls openCalories once no food is half typed
  if (offline && !(token && offlineDone && offlineTab === 'workout')) {
    return (
      <OfflineApp
        token={token}
        serverDown={serverDown}
        calories={tabs.calories}
        tab={offlineTab}
        onTab={setOfflineTab}
        done={offlineDone}
        onDone={() => (token ? setOffline(false) : setOfflineDone(true))}
        onRetry={signInAgain}
        onOpenCalories={openCalories}
      />
    );
  }

  // Signed out, every page has the light or dark button in the corner
  const signedOut = (form) => (
    <>
      {form}
      <ThemeButton />
    </>
  );
  const loggedIn = async ({ remember, ...login }) => {
    // The new email's link was waiting for this. Changing it signs them out again, so what shows is still
    // the login form
    if (emailWaits) {
      let said = t('app.emailChangedLogInTo');
      try {
        await confirmEmail(login.accessToken, emailToken);
      } catch (err) {
        // No signal, or the server is down: the next log in tries again
        if (!err.status || err.status >= 500) throw err;
        said = err.message;
      }
      localStorage.removeItem(LOG_OUT_OWED);
      setEmailWaits(false);
      backToLogin('', said);
      return;
    }
    // Not staying logged in also forgets whoever did before on this phone, as the API drops
    // their cookie: offline mode would otherwise open as them
    rememberUser(remember ? login.accessToken : null);
    // The login replaced or cleared the last member's cookie, so there's none left to end
    localStorage.removeItem(LOG_OUT_OWED);
    setNotice('');
    setSession(login);
  };
  if (!token && page === 'create') {
    return signedOut(
      <CreateAccountForm initialEmail={email} onBack={backToLogin} onLoggedIn={loggedIn} />,
    );
  }
  if (!token && page === 'reactivate') {
    return signedOut(<ReactivateAccountForm initialEmail={email} onBack={backToLogin} />);
  }
  if (!token && page === 'forgot') {
    return signedOut(<ForgotPasswordForm initialEmail={email} onBack={backToLogin} />);
  }
  if (!token && page === 'reset') {
    return signedOut(<ResetPasswordForm token={resetToken} onBack={backToLogin} />);
  }
  // go(), so the browser's Back button returns here from Sign up or Log in. Its light or dark button
  // is in its own footer
  if (!token && page === 'home') {
    return <Welcome onCreateAccount={() => go('create')} onLogIn={() => go('login')} />;
  }
  if (!token) {
    return signedOut(
      <LoginForm
        // A fresh form after the new email's link used the last one
        key={emailWaits ? 'email' : 'login'}
        initialEmail={email}
        onHome={() => go('home')}
        notice={notice}
        appLink={appLink}
        onLoggedIn={loggedIn}
        onCreateAccount={(e) => openPage('create', e)}
        onReactivateAccount={(e) => openPage('reactivate', e)}
        onForgotPassword={(e) => openPage('forgot', e)}
      />,
    );
  }
  // Never gave a date of birth: joined with Apple or Google, or before signing up asked for one.
  // An older API doesn't say (undefined), so it isn't asked for
  if (profile?.ageChecked === false) {
    return signedOut(
      <AgeGate
        token={token}
        name={profile.firstName}
        onSaved={() => setProfile((p) => ({ ...p, ageChecked: true }))}
        onLogOut={handleLogOut}
      />,
    );
  }
  // Signed in, but this version of the privacy policy isn't accepted yet. Only once the profile has
  // loaded: offline, or while it loads, the app opens as usual
  if (profile && profile.privacyAccepted !== POLICY_VERSION) {
    return (
      <div className="admin-page">
        <Suspense fallback={splash}>
          <PrivacyGate
            token={token}
            changed={profile.privacyAccepted != null}
            onAccepted={(version) => setProfile((p) => ({ ...p, privacyAccepted: version }))}
            onLogOut={handleLogOut}
          />
        </Suspense>
      </div>
    );
  }
  return (
    <div className={opening ? 'admin-page opening' : 'admin-page'}>
      {/* In place of all the rest while `opening`, and while the dashboard finds out whether it's a new
          member's set-up (HomeScreen.jsx). One element for both, or the logo would fade in twice */}
      {splash}
      <NavBar
        token={token}
        profile={known}
        // Signed in, the login, sign-up and reset pages show the dashboard, and so does the PT tab once
        // it's gone
        page={
          ['login', 'create', 'reset'].includes(page) || (page === 'coach' && known && !ptTab)
            ? 'home'
            : page
        }
        isAdmin={session.isAdmin}
        showCalories={tabs.calories}
        showWorkout={tabs.workout}
        unread={unread}
        onNavigate={go}
      />
      <Suspense fallback={pageWaiting}>{signedInPage()}</Suspense>
      <DraftAsk onCarryOn={() => go('workout')} />
      <div className="float-notes">
        <Reconnect />
        <ExportNote token={token} onAccount={page === 'account'} />
      </div>
      {profile?.announcement && (
        <WhatsNew notice={profile.announcement} onClose={closeAnnouncement} />
      )}
    </div>
  );
}
