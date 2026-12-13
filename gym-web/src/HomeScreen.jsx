import { useEffect, useState } from 'react';
import { getFood, getHealth, getRoutines, getWorkout, getWorkoutDays, getWorkouts } from './api';
import CaloriesCard, { LastEntryCard } from './CaloriesCard';
import ConfirmDialog from './ConfirmDialog';
import { loadDraft, saveDraft } from './Draft';
import ErrorMsg from './ErrorMsg';
import MuscleCard from './MuscleCard';
import { nextRoutine } from './nextRoutine';
import NextUp from './NextUp';
import PtInviteCard from './PtInviteCard';
import { drop, onOutboxChange, reopen, useRefused, userIdOf, useWaiting } from './outbox';
import ReadySplits from './ReadySplits';
import { FREE_ROUTINES } from './RoutineList';
import Skeleton from './Skeleton';
import { dayKey, duration, shortDate } from './week';
import WeekCard from './WeekCard';
import WorkoutCalendar from './WorkoutCalendar';
import WorkoutCard from './WorkoutCard';
import WorkoutDetail from './WorkoutDetail';
import useLoad, { prefetch } from './useLoad';
import WorkoutScreen from './WorkoutScreen';

// The member's home screen: this week, the last workout, and every workout before it.
// ptInvites: PT invites waiting for an answer (the profile's); the card loads them only when there are some
export default function HomeScreen({
  token,
  showCalories,
  showWorkout,
  onOpenCalories,
  plus,
  ptInvites = 0,
  onCoachChanged,
}) {
  const [view, setView] = useState('home'); // 'home', 'active', or the id of a workout to show
  const [editing, setEditing] = useState(null); // a saved workout open for editing
  const [repeat, setRepeat] = useState(null); // a new workout laid out: "Do this again", or Start on the next routine
  const [error, setError] = useState(''); // from Show older, or reopening a refused workout
  const waiting = useWaiting(token, 'workout');
  const refused = useRefused(token, 'workout');
  const [discarding, setDiscarding] = useState(false);
  const [calendar, setCalendar] = useState(false); // History as a month calendar instead of a list
  const [picked, setPicked] = useState(null); // the day tapped on the calendar, YYYY-MM-DD
  const [planning, setPlanning] = useState(false); // the ready-made plans sheet is open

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
  // Today's calories, for the Calories card and the last food logged, which sits after every other
  // card. Loads again when the member comes back here. The dashboard works without them, so a
  // failure just leaves them out. profile: undefined = loading; null = nothing saved yet
  const calories = view === 'home' && showCalories;
  const { data: profile } = useLoad(
    () => (calories ? getHealth(token) : null),
    [token, calories],
    'health',
  );
  const { data: entries, reload: reloadFood } = useLoad(
    () => (calories ? getFood(token, dayKey(new Date())) : null),
    [token, calories],
    `food-${dayKey(new Date())}`,
  );
  // A food logged with no signal uploaded: the Calories card's total changed
  useEffect(() => onOutboxChange(reloadFood), [reloadFood]);
  // The routines, for the one to do next at the top (null if they fail to load and none are kept
  // from before: the top is then Today)
  const training = view === 'home' && showWorkout;
  const routineList = useLoad(
    () => (training ? getRoutines(token) : null),
    [token, training],
    'routines',
  );
  const routines = routineList.data ?? (routineList.error ? null : undefined);
  // Not during a workout: the Workout card's Resume is the way back to it. The top waits for both
  // lists, so it doesn't show Today and then swap to a routine
  const next =
    routines && workouts && !loadDraft(userIdOf(token)) ? nextRoutine(routines, workouts) : null;
  const waitingTop = showWorkout && !history.error && (routines === undefined || !workouts);
  const today = new Date().toLocaleDateString(undefined, {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  });

  // Another view, or back home; a message about the last one doesn't follow
  function show(next) {
    setError('');
    setView(next);
  }

  async function showOlder() {
    setError('');
    try {
      const page = await getWorkouts(token, workouts.length);
      // Merged by id: a workout saved meanwhile shifts the pages, which would repeat one
      history.setData((h) => ({
        ...h,
        list: [...h.list, ...page.filter((p) => !h.list.some((w) => w.id === p.id))],
        more: page.length === 200,
      }));
    } catch (err) {
      setError(err.message);
    }
  }

  // A refused workout back on the workout screen, to fix (e.g. take out an exercise that was
  // deleted while it waited) and finish again, instead of losing every set in it
  function openRefused() {
    const me = userIdOf(token);
    if (loadDraft(me)) {
      setError('Finish or discard the workout in progress first, then open this one.');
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
      return { ...draft, past: true, minutes: String(minutes) };
    };
    if (reopen(token, (draft) => saveDraft(me, asPast(draft)))) show('active');
    else setError("This one was saved by an older version of the app and can't be opened.");
  }

  // History's rows: every workout loaded, or on the calendar only the day picked
  const shown =
    workouts && calendar ? workouts.filter((w) => dayKey(new Date(w.date)) === picked) : workouts;

  if (editing) {
    return (
      <WorkoutScreen token={token} plus={plus} saved={editing} onDone={() => setEditing(null)} />
    );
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
        onEdit={setEditing}
        onRepeat={(draft) => {
          setRepeat(draft);
          show('active');
        }}
      />
    );
  }

  return (
    <main className="admin-content">
      {!waitingTop &&
        (next ? (
          <NextUp
            token={token}
            plus={plus}
            date={today}
            next={next}
            older={history.data.more}
            onStart={(draft) => {
              setRepeat(draft);
              show('active');
            }}
          />
        ) : (
          <div className="page-head">
            <h1 className="page-title today-title">Today</h1>
            <p className="row-sub">{today}</p>
          </div>
        ))}
      {ptInvites > 0 && <PtInviteCard token={token} onChanged={onCoachChanged} />}
      {waiting > 0 && (
        <p className="hint" role="status">
          {waiting} {waiting === 1 ? 'workout is' : 'workouts are'} saved on this device and will
          upload when you're back online.
        </p>
      )}
      <ErrorMsg>{refused && `A workout couldn't be saved: ${refused}`}</ErrorMsg>
      {refused && (
        <>
          <button className="link-btn" type="button" onClick={openRefused}>
            Open it to fix
          </button>
          <button className="link-btn danger" type="button" onClick={() => setDiscarding(true)}>
            Discard it
          </button>
        </>
      )}
      {discarding && (
        <ConfirmDialog
          title="Discard this workout?"
          body="The server refused it, so it can't be saved. Discarding deletes it from this phone."
          confirmLabel="Discard"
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
          free={plus ? Infinity : FREE_ROUTINES - (routines?.length ?? 0)}
          onAdded={routineList.reload}
          onClose={() => setPlanning(false)}
        />
      )}
      <ErrorMsg>{error || history.error}</ErrorMsg>
      {workouts === undefined && !history.error && <Skeleton cards={3} />}

      {workouts && (
        <>
          <WeekCard dates={days ?? workouts.map((w) => w.date)} />
          <div className="dash">
            {showWorkout && (
              <WorkoutCard
                token={token}
                last={workouts[0]}
                quiet={!!next}
                onStart={() => show('active')}
                onOpen={show}
                onPlans={routines?.length === 0 ? () => setPlanning(true) : undefined}
              />
            )}
            {showCalories && (
              <CaloriesCard profile={profile} entries={entries} onOpen={onOpenCalories} />
            )}
            <MuscleCard token={token} />
            {workouts.length > 0 && (
              <section className="card" aria-labelledby="history-title">
                <div className="section-head split-head">
                  <h2 id="history-title" className="section-title">
                    History
                  </h2>
                  <button
                    className={calendar ? 'pill-btn filled' : 'pill-btn'}
                    type="button"
                    aria-pressed={calendar}
                    onClick={() => setCalendar(!calendar)}
                  >
                    Calendar
                  </button>
                </div>
                {calendar && (
                  <WorkoutCalendar
                    dates={days ?? workouts.map((w) => w.date)}
                    picked={picked}
                    onPick={setPicked}
                  />
                )}
                {calendar && picked && shown.length === 0 && (
                  <p className="hint">
                    That day is further back than History has loaded. Tap Show older workouts.
                  </p>
                )}
                <div className="list">
                  {shown.map((w) => (
                    <button
                      className="row"
                      type="button"
                      key={w.id}
                      onClick={() => show(w.id)}
                      // A mouse resting on it: the workout loads before the click
                      onPointerEnter={(e) =>
                        e.pointerType === 'mouse' &&
                        prefetch(`workout-${w.id}`, () => getWorkout(token, w.id))
                      }
                    >
                      <span className="row-text">
                        {w.name}
                        <span className="row-sub">{shortDate(w.date)}</span>
                      </span>
                      <span className="row-end">
                        {w.sets} {w.sets === 1 ? 'set' : 'sets'}
                        {w.durationSec ? ` in ${duration(w.durationSec)}` : ''}
                      </span>
                    </button>
                  ))}
                </div>
                {history.data.more && (
                  <button className="link-btn" type="button" onClick={showOlder}>
                    Show older workouts
                  </button>
                )}
              </section>
            )}
            {showCalories && (
              <LastEntryCard profile={profile} entries={entries} onOpen={onOpenCalories} />
            )}
          </div>
        </>
      )}
    </main>
  );
}
