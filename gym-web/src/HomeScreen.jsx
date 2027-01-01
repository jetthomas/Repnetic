import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { getFood, getHealth, getRoutines, getWorkout, getWorkoutDays, getWorkouts } from './api';
import CaloriesCard from './CaloriesCard';
import ConfirmDialog from './ConfirmDialog';
import { loadDraft, saveDraft } from './Draft';
import { startedElsewhere, useDraftNews } from './draftSync';
import ErrorMsg from './ErrorMsg';
import FirstDay from './FirstDay';
import FoodSheet from './FoodSheet';
import { nextRoutine } from './nextRoutine';
import NextUp, { NextUpWaiting } from './NextUp';
import usePageShape from './pageShape';
import PtInviteCard from './PtInviteCard';
import { drop, onOutboxChange, reopen, useRefused, userIdOf, useWaiting } from './outbox';
import ReadySplits from './ReadySplits';
import RecapCard from './RecapCard';
import { FREE_ROUTINES } from './RoutineList';
import targets from './targets';
import { dayKey } from './week';
import WorkoutRow from './WorkoutRow';
import WeekCard from './WeekCard';
import WorkoutCalendar from './WorkoutCalendar';
import WorkoutCard from './WorkoutCard';
import WorkoutDetail from './WorkoutDetail';
import useBackView from './useBackView';
import useLoad, { prefetch } from './useLoad';
import useSubmit from './useSubmit';
import useToday from './useToday';
import WorkoutScreen from './WorkoutScreen';
import YearReview from './YearReview';
import { t } from './text';

// The member's home screen: this week, the routine to do next, today's calories, the last 7 days, and
// every workout done.
// ptInvites: PT invites waiting for an answer (the profile's); the card loads them only when there are some.
// invites: the invites themselves, when App has just asked (/me/coach), so the card needn't ask again
export default function HomeScreen({
  token,
  showCalories,
  showWorkout,
  onOpenCalories,
  onOpenWorkout,
  onOpenProgress,
  plus,
  ptInvites = 0,
  invites,
  onCoachChanged,
}) {
  // 'home', 'active', or the id of a workout to show. In history, so Back returns to the dashboard;
  // a workout finished or thrown away since can't be gone back to
  const [view, openView, closeView] = useBackView(
    'dash',
    'home',
    (v) => v !== 'active' || !!loadDraft(userIdOf(token)),
  );
  // The workout open for editing. History holds only its id: the workout itself would stay there for
  // whoever logs in next, and Forward would reopen it as it was before a save
  const [editId, setEditId, closeEditing] = useBackView('dashEdit', null);
  const [saved, setSaved] = useState(null);
  const [repeat, setRepeat] = useState(null); // a new workout laid out: "Do this again", or Start on the next routine
  const [error, setError] = useState(''); // from reopening a refused workout
  const older = useSubmit();
  const waiting = useWaiting(token, 'workout');
  const refused = useRefused(token, 'workout');
  const [discarding, setDiscarding] = useState(false);
  const [calendar, setCalendar] = useState(false); // History as a month calendar instead of a list
  const [picked, setPicked] = useState(null); // the day tapped on the calendar, YYYY-MM-DD
  const [planning, setPlanning] = useState(false); // the ready-made plans sheet is open
  const [all, setAll] = useState(false); // History shows every workout loaded, not just the latest
  const [logging, setLogging] = useState(null); // the meal the food sheet is open for
  // The set-up for a member with nothing here yet, answered or put off on this device
  const firstKey = `first-day-${userIdOf(token)}`;
  const [firstDone, setFirstDone] = useState(() => localStorage.getItem(firstKey) !== null);

  // Loads again when the member comes back to this screen.
  // list: History, a page of 200 at a time; more: there may be older ones. days: when every
  // workout started, for the streak, not just the first page's; null if that fails (an API not
  // updated yet), and the page will do. undefined = still loading
  const history = useLoad(
    () =>
      view === 'home'
        ? Promise.all([getWorkouts(token), getWorkoutDays(token).catch(() => null)]).then(
            ([list, days]) => ({ list, more: list.length === 200, days }),
          )
        : null,
    [token, view],
    'history',
  );
  // A waiting workout uploaded (or another started waiting): History changed, so load it again
  const { reload } = history;
  useEffect(() => onOutboxChange(reload), [reload]);
  const workouts = history.data?.list;
  const days = history.data?.days ?? null;
  const day = useToday();
  // Today's calories, for the Calories card. Loads again when the member comes back here. The dashboard works without them, so a
  // failure just leaves them out. profile: undefined = loading; null = nothing saved yet
  const calories = view === 'home' && showCalories;
  const {
    data: profile,
    error: profileError,
    reload: reloadProfile,
  } = useLoad(() => (calories ? getHealth(token) : null), [token, calories], 'health');
  const {
    data: entries,
    error: foodError,
    reload: reloadFood,
  } = useLoad(() => (calories ? getFood(token, day) : null), [token, calories, day], `food-${day}`);
  // A food logged with no signal uploaded: the Calories card's total changed
  useEffect(() => onOutboxChange(reloadFood), [reloadFood]);
  // The routines, for the one to do next at the top (null if they fail to load and none are kept
  // from before: the top is then a plain Start)
  const training = view === 'home' && showWorkout;
  const routineList = useLoad(
    () => (training ? getRoutines(token) : null),
    [token, training],
    'routines',
  );
  const routines = routineList.data ?? (routineList.error ? null : undefined);
  // Up next: the workout in progress to go back to, else the next routine, else a plain Start. Only
  // the first can show before both lists load
  const draft = training ? loadDraft(userIdOf(token)) : null;
  // Until `checked`, one may be in progress on another device; then this shows it too
  const { checked, note } = useDraftNews();
  // It was finished on another device: History has it now
  useEffect(() => {
    if (note) reload();
  }, [note, reload]);
  const next = routines && workouts ? nextRoutine(routines, workouts) : null;
  const target = profile === undefined ? undefined : !!(profile && targets(profile));
  // What holds the cards' places while they load looks like the ones they'll be
  const shape = usePageShape(token, {
    workouts: workouts && workouts.length > 0,
    routines: routines?.length,
    target,
  });
  // Something here already: the set-up isn't for them, so the next visit needn't wait to find out
  const settled = workouts?.length > 0 || routines?.length > 0 || !!target;
  useEffect(() => {
    if (settled) localStorage.setItem(firstKey, '1');
  }, [settled, firstKey]);

  // Another view, or back home; a message about the last one doesn't follow
  function show(next, options) {
    setError('');
    older.setMessage('');
    if (next === 'home') closeView();
    else openView(next, options);
  }

  const showOlder = () =>
    older.run(async () => {
      const page = await getWorkouts(token, workouts.length);
      // Merged by id: a workout saved meanwhile shifts the pages, which would repeat one
      history.setData((h) => ({
        ...h,
        list: [...h.list, ...page.filter((p) => !h.list.some((w) => w.id === p.id))],
        more: page.length === 200,
      }));
    });

  // A refused workout back on the workout screen, to fix (e.g. take out an exercise that was
  // deleted while it waited) and finish again, instead of losing every set in it
  function openRefused() {
    const me = userIdOf(token);
    if (loadDraft(me)) {
      setError(t('homeScreen.finishOrDiscardTheWorkout'));
      return;
    }
    // Back as a workout typed in afterwards, with the length it had: as a live one its clock would
    // run from days ago, and ticking one more set would save it as 24 hours
    const asPast = (draft) => {
      const ticks = draft.exercises
        .flatMap((e) => e.sets)
        .map((s) => s.doneAt)
        .filter(Boolean);
      const minutes = ticks.length
        ? Math.round((Math.max(...ticks) - draft.startedAt) / 60000)
        : '';
      // Refused, so never saved: a new id, as the old one is over on their other devices
      const clientId = crypto.randomUUID();
      return { ...draft, clientId, past: true, minutes: String(minutes) };
    };
    if (reopen(token, (draft) => saveDraft(me, asPast(draft)))) show('active');
    else setError(t('homeScreen.thisOneWasSavedBy'));
  }

  // History's rows: a day picked on the calendar, else the latest 5 until Show all
  const onDay = calendar && picked;
  const listed = onDay ? workouts?.filter((w) => dayKey(new Date(w.date)) === picked) : workouts;
  const shown = onDay || all ? listed : listed?.slice(0, 5);
  // Older workouts load by themselves before the end of the list is reached, or while the day picked
  // is still further back. Show older workouts stays, for when that fails
  const nearEnd = useRef(null);
  const wantsOlder = onDay ? shown?.length === 0 : all;
  const loadedSoFar = workouts?.length;
  const loadOlder = useEffectEvent(showOlder);
  useEffect(() => {
    if (!wantsOlder || !nearEnd.current) return;
    const seen = new IntersectionObserver(([end]) => end.isIntersecting && loadOlder(), {
      rootMargin: '1000px',
    });
    seen.observe(nearEnd.current);
    return () => seen.disconnect();
  }, [wantsOlder, loadedSoFar, view]);

  if (editId && saved?.id === editId) {
    const done = () => {
      setSaved(null);
      closeEditing();
    };
    return <WorkoutScreen token={token} plus={plus} saved={saved} onDone={done} />;
  }
  if (view === 'active') {
    return (
      <WorkoutScreen
        token={token}
        plus={plus}
        start={repeat ?? true}
        onDone={() => {
          setRepeat(null);
          show('home');
        }}
      />
    );
  }
  if (view !== 'home') {
    return (
      <WorkoutDetail
        token={token}
        plus={plus}
        id={view}
        onBack={() => show('home')}
        onEdit={(workout) => {
          setSaved(workout);
          setEditId(workout.id);
        }}
        onRepeat={(draft) => {
          setRepeat(draft);
          // In the workout's place: Finish then goes back to the dashboard
          show('active', { replace: true });
        }}
      />
    );
  }

  // Nothing here yet, and no PT's invite to answer first: the set-up, in the empty dashboard's place
  const maybeNew =
    !firstDone &&
    training &&
    calories &&
    !draft &&
    !waiting &&
    !(invites ? invites.length : ptInvites) &&
    !settled;
  const loaded = checked && workouts && routines !== undefined && target !== undefined;
  // Not known yet which of the two: the logo stays up (index.css), not one that then turns into the other
  if (maybeNew && !loaded && !history.error && !profileError) return <div className="undecided" />;
  if (maybeNew && loaded && routines)
    return (
      <FirstDay
        token={token}
        profile={profile}
        onDone={(changed) => {
          localStorage.setItem(firstKey, '1');
          setFirstDone(true);
          if (!changed) return;
          routineList.reload();
          reloadProfile();
        }}
      />
    );

  return (
    <main className="admin-content dashboard">
      <h1 className="visually-hidden">{t('homeScreen.dashboard')}</h1>
      <WeekCard
        dates={workouts ? (days ?? workouts.map((w) => w.date)) : history.error ? null : undefined}
        any={workouts?.length > 0}
      />
      {/* A decision waiting on the member, so it comes before the rest */}
      {(invites ? invites.length : ptInvites) > 0 && (
        <PtInviteCard token={token} invites={invites} onChanged={onCoachChanged} />
      )}
      {training &&
        !draft &&
        !history.error &&
        !(workouts && routines !== undefined && checked) &&
        (shape.routines === 0 ? (
          <WorkoutCard waiting any={shape.workouts} onPlans={() => {}} />
        ) : (
          <NextUpWaiting />
        ))}
      {next && !draft && checked && (
        <NextUp
          token={token}
          plus={plus}
          next={next}
          onStart={(laidOut) => {
            setRepeat(laidOut);
            show('active');
          }}
          onPickOther={onOpenWorkout}
        />
      )}
      {training && (draft || (workouts && routines !== undefined && !next && checked)) && (
        <WorkoutCard
          draft={draft}
          elsewhere={!!draft && startedElsewhere(userIdOf(token), draft)}
          any={workouts?.length > 0}
          onStart={() => show('active')}
          onPlans={routines?.length === 0 ? () => setPlanning(true) : undefined}
        />
      )}
      {/* Under Up next: above it, Start workout went under the tab bar on a small phone */}
      {training && <YearReview token={token} seasonal />}
      {note && (
        <p className="hint" role="status">
          {note}
        </p>
      )}
      {waiting > 0 && (
        <p className="hint" role="status">
          {t('homeScreen.workoutsAreSavedOnThis', { n: waiting })}
        </p>
      )}
      {refused && (
        <section className="card" aria-labelledby="refused-title">
          <h2 id="refused-title" className="section-title">
            {t('homeScreen.aWorkoutCouldntBeSaved')}
          </h2>
          <ErrorMsg>{refused}</ErrorMsg>
          <div className="card-actions">
            <button className="outline-btn" type="button" onClick={openRefused}>
              {t('homeScreen.openItToFix')}
            </button>
            <button
              className="outline-btn danger"
              type="button"
              onClick={() => setDiscarding(true)}
            >
              {t('homeScreen.discardIt')}
            </button>
          </div>
        </section>
      )}
      {discarding && (
        <ConfirmDialog
          title={t('homeScreen.discardThisWorkout')}
          body={t('homeScreen.theServerRefusedItSo')}
          confirmLabel={t('homeScreen.discard')}
          danger
          onConfirm={() => {
            drop(token, 'workout');
            setDiscarding(false);
          }}
          onCancel={() => setDiscarding(false)}
        />
      )}
      {/* Adding a plan reloads the routines, so the next one shows at the top with its Start */}
      {planning && (
        <ReadySplits
          token={token}
          free={plus ? Infinity : FREE_ROUTINES - (routines?.filter((r) => !r.fromPt).length ?? 0)}
          onAdded={routineList.reload}
          onClose={() => setPlanning(false)}
        />
      )}
      {logging && (
        <FoodSheet
          token={token}
          plus={plus}
          date={day}
          meal={logging}
          onAdded={() => {
            setLogging(null);
            reloadFood();
          }}
          onClose={() => setLogging(null)}
        />
      )}
      <ErrorMsg>{error || older.message || history.error}</ErrorMsg>
      {(workouts || !history.error) && (
        <div className="dash">
          {showCalories && (
            <CaloriesCard
              profile={profile}
              entries={entries}
              unset={shape.target === false}
              error={profileError || foodError}
              onRetry={() => {
                reloadProfile();
                reloadFood();
              }}
              onOpen={onOpenCalories}
              onLog={setLogging}
            />
          )}
          {/* Nothing to show a new member yet, and left out with the Workout tab */}
          {showWorkout && shape.workouts !== false && (
            <RecapCard
              token={token}
              plus={plus}
              workouts={workouts}
              onOpenProgress={onOpenProgress}
            />
          )}
        </div>
      )}
      {workouts?.length > 0 && (
        <section className="home-history" aria-labelledby="history-title">
          <div className="section-head split-head">
            <h2 id="history-title" className="section-title">
              {t('homeScreen.history')}
            </h2>
            <button
              className="outline-btn"
              type="button"
              aria-label={calendar ? t('homeScreen.closeCalendar') : undefined}
              onClick={() => setCalendar(!calendar)}
            >
              {calendar ? t('homeScreen.close') : t('homeScreen.calendar')}
            </button>
          </div>
          {calendar && (
            <WorkoutCalendar
              dates={days ?? workouts.map((w) => w.date)}
              picked={picked}
              onPick={setPicked}
            />
          )}
          {onDay && shown.length === 0 && (
            <p className="hint">{t('homeScreen.thatDayIsFurtherBack')}</p>
          )}
          <div className="list history">
            {shown.map((w) => (
              <WorkoutRow
                key={w.id}
                workout={w}
                onClick={() => show(w.id)}
                // A mouse resting on it: the workout loads before the click
                onPointerEnter={(e) =>
                  e.pointerType === 'mouse' &&
                  prefetch(`workout-${w.id}`, () => getWorkout(token, w.id))
                }
              />
            ))}
          </div>
          {listed.length > shown.length && (
            <div className="card-actions">
              <button className="outline-btn" type="button" onClick={() => setAll(true)}>
                {t('homeScreen.showAllWorkouts')}
              </button>
            </div>
          )}
          {(onDay || all) && history.data.more && (
            <div className="card-actions">
              <button className="outline-btn" type="button" ref={nearEnd} onClick={showOlder}>
                {older.loading ? t('homeScreen.loading') : t('homeScreen.showOlderWorkouts')}
              </button>
            </div>
          )}
        </section>
      )}
    </main>
  );
}
