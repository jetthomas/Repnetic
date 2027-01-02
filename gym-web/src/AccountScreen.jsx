import { useEffect, useState } from 'react';
import {
  deleteAccount,
  deleteAvatar,
  eraseAccount,
  openPortal,
  putAvatar,
  putLanguage,
  putMarketing,
} from './api';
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
import confirmation from './confirmation';
import { displayName } from './names';
import PasswordField from './PasswordField';
import ProfilePhoto from './ProfilePhoto';
import Reminders from './Reminders';
import { SelectRow, SwitchRow } from './SettingRows';
import { inPhoneApp, onPhone, pushState, turnOffPush, turnOnPush } from './push';
import { providerName, socialProviders } from './socialSignIn';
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
import { dateOf, LANGUAGE, LANGUAGES, switchTo, t } from './text';
import rich from './rich';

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
  onOpen, // opens another page: 'admin', 'progress', 'exercises', 'import', 'privacy' or 'terms'
  weigh, // opens with the Weight pop-up: a reminder to weigh in was tapped
  tabs, // { workout, calories }: whether each tab shows
  onTabChanged, // (tab, on)
  onLogOut,
  onSignedOut,
}) {
  // 'name', 'email', 'password', '2fa' or null: the row whose form is showing
  const [open, setOpen] = useState(null);
  const [notice, setNotice] = useState({}); // { row, text }: what worked, said under its row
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
  const choosing = useSubmit(); // the language
  const emailing = useSubmit(); // marketing emails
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
    ? dateOf(new Date(profile.membershipEndsAt), {
        day: 'numeric',
        month: 'short',
      })
    : '';
  // Free is known at once, from this phone's last visit; a plan's end date only from the profile
  const planKnown = profile || plus === false;
  function plusLine() {
    if (isAdmin) return t('accountScreen.includedFreeForAdmins');
    if (status === 'past_due') return t('accountScreen.yourLastPaymentFailedUpdate');
    if (status === 'trialing') return t('accountScreen.freeTrialUntil', { until });
    if (plus) return t('accountScreen.paidUntil', { until });
    return t('accountScreen.barcodeScannerRecipesExerciseHow');
  }

  // Sends the browser to Stripe's Customer Portal to change card or cancel
  function manage() {
    billing.run(async () => {
      const { url } = await openPortal(token);
      window.location.assign(url);
    });
  }

  function toggle(row) {
    setNotice({});
    setOpen(open === row ? null : row);
  }

  function handleDelete(event) {
    event.preventDefault();
    deleting.run(async () => {
      const proof = await confirmation(hasPassword, deletePassword, confirmWith);
      if (!proof) return; // they closed the sheet
      if (confirming === 'delete') {
        await eraseAccount(token, proof);
        // None of it stays on this phone either: the workout in progress, and workouts and foods
        // waiting to upload, which logging out keeps. Logging out (onSignedOut) clears the rest
        forgetDraft(userIdOf(token));
        forget(token);
        onSignedOut(t('accountScreen.yourAccountAndAllIts'));
      } else {
        await deleteAccount(token, proof);
        onSignedOut();
      }
    });
  }

  const manageButton = (className) => (
    <button className={className} type="button" disabled={billing.loading} onClick={manage}>
      {billing.loading ? t('accountScreen.opening') : t('accountScreen.manageMembership')}
    </button>
  );

  // Upgrade, or Manage membership (paid up, past_due, paused...); nothing for admins
  function plusButton() {
    if (isAdmin) return null;
    // Its place held while the profile loads: on a phone it sits under the text, making the card taller
    if (!planKnown) {
      return (
        <span className="outline-btn" aria-hidden="true">
          <span className="skeleton-text">{t('accountScreen.manageMembership')}</span>
        </span>
      );
    }
    if (purchased) return manageButton('outline-btn');
    if (canJoin) {
      return (
        <button className="pill-btn filled rim" type="button" onClick={() => setUpgrading(true)}>
          <span className="rim-glow" aria-hidden="true" />
          {t('accountScreen.upgrade')}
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
  const writer =
    profile?.isCoach && profile.hasPt
      ? t('accountScreen.aClientOrYourPt')
      : profile?.isCoach
        ? t('accountScreen.aClient')
        : profile?.hasPt && t('accountScreen.yourPt');
  const pushSub = {
    blocked: inPhoneApp()
      ? t('accountScreen.blockedInYourPhonesSettings')
      : t('accountScreen.blockedInYourBrowsersSettings'),
    install: t('accountScreen.onAnIphoneAddRepnetic'),
    wait: t('accountScreen.turningOn'),
  }[push];

  // Where the row's form just was: on a phone the top of the page is far out of sight from there
  const said = (row) =>
    notice.row === row && (
      <div className="row-panel">
        <Notice>{notice.text}</Notice>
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
        {t('accountScreen.open')}
      </span>
    </button>
  );

  return (
    <main className="admin-content">
      <div className="page-head">
        <h1 className="page-title">{t('accountScreen.account')}</h1>
      </div>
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
                  {isAdmin
                    ? t('accountScreen.admin')
                    : plus
                      ? t('accountScreen.plus')
                      : t('accountScreen.freePlan')}
                </span>
              </div>
              <div className="profile-links">
                <label className="link-btn">
                  {t('accountScreen.changePhoto')}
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
                    {t('accountScreen.removePhoto')}
                  </button>
                )}
              </div>
              {photoSavedAt > 0 && (
                <p key={photoSavedAt} className="msg success photo-saved" role="status">
                  {t('accountScreen.photoSaved')}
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
                  <span className="skeleton-text">{t('accountScreen.yourName')}</span>
                </div>
                <div className="profile-email">
                  <span className="skeleton-text">{t('accountScreen.youExampleCom')}</span>
                </div>
                <span className="status">
                  <span className="skeleton-text">{t('accountScreen.plus')}</span>
                </span>
              </div>
              <div className="profile-links" aria-hidden="true">
                <span className="link-btn">
                  <span className="skeleton-text">{t('accountScreen.changePhoto')}</span>
                </span>
              </div>
            </>
          )}
        </aside>

        <div className="account-cards">
          {/* The one white panel only when there's something to do: join, or fix a payment */}
          <section
            className={purchased || isAdmin || !planKnown ? 'card split' : 'card split plus'}
            aria-labelledby="plus-title"
          >
            <div>
              <h2 id="plus-title" className="section-title">
                {t('accountScreen.repneticPlus')}
              </h2>
              <p className="row-sub">
                {planKnown || isAdmin ? (
                  plusLine()
                ) : (
                  <span className="skeleton-text" aria-hidden="true">
                    {t('accountScreen.paidUntil12Jan')}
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
              {t('accountScreen.progressAndMeasurements')}
            </h2>
            <div className="group">
              {pageRow(
                t('accountScreen.progress'),
                t('accountScreen.yourLiftsMusclesTrainedAnd'),
                () => onOpen('progress'),
              )}
              {pageRow(t('accountScreen.weight'), t('accountScreen.todaysWeighInAndYour'), () =>
                setMeasuring('weight'),
              )}
              {pageRow(
                t('accountScreen.bodyMeasurements'),
                t('accountScreen.waistChestHipsArmAnd'),
                () => setMeasuring('body'),
              )}
            </div>
          </section>
          {measuring && (
            <MeasureSheet which={measuring} token={token} onClose={() => setMeasuring(null)} />
          )}

          {/* Mostly kept on this device. Language, reminders, name, sign-in and data are the account's */}
          <section className="settings" aria-labelledby="settings-title">
            <h2 id="settings-title" className="group-title">
              {t('accountScreen.settings')}
            </h2>
            <div className="group">
              <Fold
                name="settings-workouts"
                title={t('accountScreen.workouts')}
                sub={t('accountScreen.unitRestRirMyExercises')}
              >
                <div className="group">
                  <SelectRow
                    id="weight-unit"
                    label={t('accountScreen.weightUnit')}
                    value={unit}
                    options={['kg', 'lb'].map((u) => [u, u])}
                    onChange={(v) => {
                      setUnit(v);
                      saveWeightUnit(v);
                    }}
                  />
                  <SelectRow
                    id="rest-seconds"
                    label={t('accountScreen.defaultRest')}
                    sub={t('accountScreen.eachExerciseCanHaveIts')}
                    value={restSeconds}
                    options={[60, 90, 120, 180, 240, 300].map((s) => [s, clock(s * 1000)])}
                    onChange={(v) => {
                      setRestSeconds(v);
                      saveRestSeconds(v);
                    }}
                  />
                  <SwitchRow
                    id="show-rir"
                    label={t('accountScreen.showRirOnSets')}
                    sub={t('accountScreen.howManyMoreRepsYou')}
                    checked={showRir}
                    onChange={(on) => {
                      setShowRir(on);
                      saveRirShown(on);
                    }}
                  />
                  {pageRow(
                    t('accountScreen.myExercises'),
                    t('accountScreen.onesTheLibraryIsMissing'),
                    () => onOpen('exercises'),
                  )}
                  {pageRow(
                    t('accountScreen.importWorkouts'),
                    t('accountScreen.fromACsvExport'),
                    () => onOpen('import'),
                  )}
                  <SwitchRow
                    id="show-workout"
                    label={t('accountScreen.workoutTab')}
                    sub={t('accountScreen.pastWorkoutsStayInHistory')}
                    checked={tabs.workout}
                    onChange={(on) => onTabChanged('workout', on)}
                  />
                </div>
              </Fold>
              <Fold
                name="settings-food"
                title={t('accountScreen.foodAndWeight')}
                sub={t('accountScreen.weighInsWaterGoalRecipes')}
              >
                <div className="group">
                  <SelectRow
                    id="weigh-in-every"
                    label={t('accountScreen.weighIn')}
                    sub={t('accountScreen.theWeightCardShowsWhen')}
                    value={weighIn}
                    options={[1, 2, 3, 4, 5, 6, 7].map((days) => [days, everyText(days)])}
                    onChange={(v) => {
                      setWeighIn(v);
                      saveWeighInEvery(v);
                    }}
                  />
                  <SelectRow
                    id="water-goal"
                    label={t('accountScreen.waterGoal')}
                    sub={t('accountScreen.theWaterCardOnCalories')}
                    value={waterGoalMl}
                    options={[1500, 2000, 2500, 3000, 3500, 4000].map((ml) => [
                      ml,
                      waterText(ml, waterUnit(unit)),
                    ])}
                    onChange={(v) => {
                      setWaterGoalMl(v);
                      saveWaterGoal(v);
                    }}
                  />
                  <SwitchRow
                    id="show-recipes"
                    label={t('accountScreen.recipes')}
                    sub={t('accountScreen.onCaloriesAndInAdd')}
                    checked={recipesOn}
                    onChange={(on) => {
                      setRecipesOn(on);
                      showRecipes(on);
                    }}
                  />
                  <SwitchRow
                    id="show-calories"
                    label={t('accountScreen.caloriesTab')}
                    sub={t('accountScreen.yourEntriesAreKeptEither')}
                    checked={tabs.calories}
                    onChange={(on) => onTabChanged('calories', on)}
                  />
                </div>
              </Fold>
              <Fold
                name="settings-app"
                title={t('accountScreen.app')}
                sub={
                  push && writer
                    ? t('accountScreen.messageNotificationsRemindersDarkMode')
                    : push
                      ? t('accountScreen.remindersDarkMode')
                      : t('accountScreen.darkModeLanguage')
                }
              >
                <div className="group">
                  {push && writer && (
                    <SwitchRow
                      id="message-push"
                      label={t('accountScreen.messageNotifications')}
                      sub={
                        pushSub ??
                        (onPhone()
                          ? t('accountScreen.onThisPhoneWhenWrites', { writer })
                          : t('accountScreen.onThisComputerWhenWrites', { writer }))
                      }
                      checked={push === 'on'}
                      onChange={(on) =>
                        pushing.run(async () => {
                          setPush(on ? 'wait' : 'off');
                          if (!on) return turnOffPush(token);
                          let now = 'off'; // it failed
                          try {
                            now = await turnOnPush(token);
                          } finally {
                            setPush(now);
                          }
                        })
                      }
                      disabled={push === 'blocked' || push === 'install'}
                    />
                  )}
                  {pushing.message && (
                    <div className="row-panel">
                      <ErrorMsg>{pushing.message}</ErrorMsg>
                    </div>
                  )}
                  {push && (
                    <Reminders
                      token={token}
                      unit={unit}
                      push={push}
                      off={pushSub}
                      onPush={setPush}
                    />
                  )}
                  <SwitchRow
                    id="dark-mode"
                    label={t('accountScreen.darkMode')}
                    sub={t('accountScreen.startsWithYourPhonesSetting')}
                    checked={theme === 'dark'}
                    onChange={(on) => setTheme(on ? 'dark' : 'light')}
                  />
                  <SelectRow
                    id="language"
                    label={t('accountScreen.language')}
                    sub={LANGUAGE !== 'en' && t('accountScreen.languageNotChecked')}
                    value={LANGUAGE}
                    options={LANGUAGES}
                    onChange={(language) =>
                      choosing.run(async () => {
                        await putLanguage(token, language);
                        switchTo(language);
                      })
                    }
                  />
                  {choosing.message && (
                    <div className="row-panel">
                      <ErrorMsg>{choosing.message}</ErrorMsg>
                    </div>
                  )}
                </div>
              </Fold>
              <Fold
                name="settings-sign-in"
                title={t('accountScreen.nameAndSignIn')}
                sub={t('accountScreen.nameEmailPasswordTwoFactor')}
              >
                <div className="group">
                  <div className="row static">
                    <span className="row-text">
                      {rich('accountScreen.name', [<span className="row-sub" />], {
                        v: profile
                          ? name || t('accountScreen.notAddedYet')
                          : wait(t('accountScreen.yourName')),
                      })}
                    </span>
                    <button
                      className="outline-btn"
                      type="button"
                      aria-expanded={open === 'name'}
                      disabled={!profile}
                      // "Change name", not one of three "Change"s in a screen reader's list of buttons
                      aria-label={
                        open === 'name'
                          ? undefined
                          : name || !profile
                            ? t('accountScreen.changeName')
                            : t('accountScreen.addName')
                      }
                      onClick={() => toggle('name')}
                    >
                      {open === 'name'
                        ? t('accountScreen.cancel')
                        : name || !profile
                          ? t('accountScreen.change')
                          : t('accountScreen.add')}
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
                          setNotice({ row: 'name', text: t('accountScreen.nameSaved') });
                        }}
                      />
                    </div>
                  )}
                  {said('name')}
                  <div className="row static">
                    <span className="row-text">
                      {rich('accountScreen.email', [<span className="row-sub" />], {
                        v: profile ? profile.email : wait('you@example.com'),
                      })}
                    </span>
                    <button
                      className="outline-btn"
                      type="button"
                      aria-expanded={open === 'email'}
                      disabled={!profile}
                      aria-label={open === 'email' ? undefined : t('accountScreen.changeEmail')}
                      onClick={() => toggle('email')}
                    >
                      {open === 'email' ? t('accountScreen.cancel') : t('accountScreen.change')}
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
                          setNotice({
                            row: 'email',
                            text: t('accountScreen.weveSentALinkTo', { email }),
                          });
                        }}
                      />
                    </div>
                  )}
                  {said('email')}
                  {/* Each row's one button opens its form below it, and becomes Cancel */}
                  <div className="row static">
                    <span className="row-text">
                      {t('accountScreen.password')}
                      {!hasPassword && (
                        <span className="row-sub">
                          {t('accountScreen.youSignInWithTo', {
                            provider: providerName(confirmWith),
                          })}
                        </span>
                      )}
                    </span>
                    {hasPassword && (
                      <button
                        className="outline-btn"
                        type="button"
                        aria-expanded={open === 'password'}
                        aria-label={
                          open === 'password' ? undefined : t('accountScreen.changePassword')
                        }
                        onClick={() => toggle('password')}
                      >
                        {open === 'password'
                          ? t('accountScreen.cancel')
                          : t('accountScreen.change')}
                      </button>
                    )}
                  </div>
                  {open === 'password' && (
                    <div className="row-panel">
                      <ChangePasswordForm
                        token={token}
                        onChanged={(newToken) => {
                          onTokenChanged(newToken);
                          setOpen(null);
                          setNotice({
                            row: 'password',
                            text: t('accountScreen.passwordChangedOtherDevicesHave'),
                          });
                        }}
                      />
                    </div>
                  )}
                  {said('password')}
                  <div className="row static">
                    <span className="row-text">
                      {hasPassword || has2fa
                        ? rich('accountScreen.twoFactorAuthenticationACode', [
                            <span className="row-sub" />,
                          ])
                        : rich('accountScreen.twoFactorAuthenticationAddA', [
                            <span className="row-sub" />,
                          ])}
                    </span>
                    <span className={`status${has2fa ? ' on' : ''}`}>
                      {has2fa ? t('accountScreen.on') : t('accountScreen.off')}
                    </span>
                    {(hasPassword || has2fa) && (
                      <button
                        className="outline-btn"
                        type="button"
                        aria-expanded={open === '2fa'}
                        onClick={() => toggle('2fa')}
                      >
                        {open === '2fa'
                          ? t('accountScreen.cancel')
                          : has2fa
                            ? t('accountScreen.turnOff')
                            : t('accountScreen.turnOn')}
                      </button>
                    )}
                  </div>
                  {open === '2fa' && (
                    <div className="row-panel">
                      {has2fa ? (
                        <TwoFactorDisable
                          token={token}
                          // Turning 2FA off signs out every session, this one included
                          onDisabled={() => onSignedOut(t('accountScreen.twoFactorIsOffLog'))}
                        />
                      ) : (
                        <TwoFactorSetup
                          token={token}
                          onTokenChanged={onTokenChanged}
                          // Turning 2FA on signs out every session, this one included
                          onEnabled={() => onSignedOut(t('accountScreen.twoFactorIsOnLog'))}
                        />
                      )}
                    </div>
                  )}
                </div>
              </Fold>
              <Fold
                name="settings-data"
                title={t('accountScreen.yourData')}
                sub={t('accountScreen.exportPrivacyPolicyTerms')}
              >
                <div className="group">
                  {/* Not while the profile loads, nor with an API that doesn't have it yet */}
                  {profile?.marketing !== undefined && (
                    <SwitchRow
                      id="marketing-emails"
                      label={t('accountScreen.marketingEmails')}
                      sub={t('accountScreen.newFeaturesTipsAndOffers')}
                      checked={profile.marketing}
                      onChange={(on) =>
                        emailing.run(async () => {
                          const show = (marketing) =>
                            onProfileChanged((p) => ({ ...p, marketing }));
                          show(on);
                          try {
                            await putMarketing(token, on);
                          } catch (err) {
                            show(!on);
                            throw err;
                          }
                        })
                      }
                    />
                  )}
                  {emailing.message && (
                    <div className="row-panel">
                      <ErrorMsg>{emailing.message}</ErrorMsg>
                    </div>
                  )}
                  <div className="row static">
                    <span className="row-text">
                      {exporting?.state === 'working'
                        ? rich('accountScreen.exportDataYouCanLeave', [
                            <span className="row-sub" />,
                          ])
                        : rich('accountScreen.exportDataAllYourWorkouts', [
                            <span className="row-sub" />,
                          ])}
                    </span>
                    <button
                      className="outline-btn"
                      type="button"
                      disabled={exporting?.state === 'working'}
                      onClick={() => startExport(token)}
                    >
                      {exporting?.state !== 'working'
                        ? t('accountScreen.export')
                        : exporting.percent === null
                          ? t('accountScreen.exporting')
                          : t('accountScreen.exporting2', { percent: exporting.percent })}
                    </button>
                  </div>
                  {pageRow(
                    t('accountScreen.privacyPolicy'),
                    t('accountScreen.whatRepneticKeepsAndWho'),
                    () => onOpen('privacy'),
                  )}
                  {pageRow(
                    t('accountScreen.terms'),
                    t('accountScreen.plusRefundsAndTrainingSafely'),
                    () => onOpen('terms'),
                  )}
                </div>
                <ErrorMsg>{exporting?.state === 'failed' && exporting.message}</ErrorMsg>
              </Fold>
              <Fold
                name="settings-help"
                title={t('accountScreen.help')}
                sub={t('accountScreen.whatsComingUpReportA')}
              >
                <div className="group">
                  {pageRow(
                    t('accountScreen.whatsComingUp'),
                    t('accountScreen.whatWereWorkingOnNext'),
                    () => setComingUp(true),
                  )}
                </div>
                <SupportForm token={token} email={profile?.email} />
              </Fold>
            </div>
          </section>
          {comingUp && <ComingUp token={token} onClose={() => setComingUp(false)} />}

          {isAdmin && (
            <section aria-labelledby="admin-title">
              <h2 id="admin-title" className="group-title">
                {t('accountScreen.admin')}
              </h2>
              <div className="group">
                {pageRow(
                  t('accountScreen.manageUsers'),
                  t('accountScreen.membersResetLinksAndThe'),
                  () => onOpen('admin'),
                )}
              </div>
            </section>
          )}

          <div>
            {waiting > 0 && (
              <p className="hint">{t('accountScreen.workoutsAreStillWaitingTo', { n: waiting })}</p>
            )}
            <button className="outline-btn wide" type="button" onClick={onLogOut}>
              {t('accountScreen.logOut')}
            </button>
          </div>

          <Fold name="settings-leave" title={t('accountScreen.deactivateOrDeleteAccount')}>
            <div className="group leave">
              <div className="row static">
                <span className="row-text">
                  <span className="row-sub">
                    {t('accountScreen.deactivatingCanBeUndoneDeleting')}
                  </span>
                </span>
                <div className="head-actions">
                  <button
                    className="outline-btn danger"
                    type="button"
                    aria-expanded={confirming === 'deactivate'}
                    onClick={() => setConfirming('deactivate')}
                  >
                    {t('accountScreen.deactivate')}
                  </button>
                  <button
                    className="outline-btn danger"
                    type="button"
                    aria-expanded={confirming === 'delete'}
                    onClick={() => setConfirming('delete')}
                  >
                    {t('accountScreen.delete')}
                  </button>
                </div>
              </div>
              {confirming && (
                <div className="row-panel">
                  <form onSubmit={handleDelete}>
                    <p className="hint">
                      {confirming === 'delete'
                        ? t('accountScreen.thisDeletesYourAccountWorkouts')
                        : t('accountScreen.thisDeactivatesYourAccountYou')}
                      {!hasPassword &&
                        t('accountScreen.asksYouToConfirmIts', {
                          provider: providerName(confirmWith),
                        })}
                    </p>
                    {hasPassword && (
                      <PasswordField
                        id="delete-password"
                        value={deletePassword}
                        onChange={setDeletePassword}
                      />
                    )}
                    <ErrorMsg>{deleting.message}</ErrorMsg>
                    <button className="login-btn danger" type="submit" disabled={deleting.loading}>
                      {confirming === 'delete'
                        ? t('accountScreen.deleteAccountForever')
                        : t('accountScreen.deactivateAccount')}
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
                      {t('accountScreen.cancel')}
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
    if (which === 'body')
      return focusOnOpen(ref.current, ref.current.querySelector('#measurement'));
  }, [ref, which]);
  const today = dayKey(new Date());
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
        <WeightCard token={token} date={today} isToday onDone={onClose} />
      ) : (
        <MeasurementsCard token={token} date={today} isToday onDone={onClose} />
      )}
    </dialog>
  );
}
