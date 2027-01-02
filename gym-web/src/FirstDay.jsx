import { useState } from 'react';
import { createRoutine } from './api';
import Brand from './Brand';
import ErrorMsg from './ErrorMsg';
import { keptExercises, loadLibrary } from './exerciseCache';
import saveFirstTargets from './firstTargets';
import { userIdOf } from './outbox';
import { routineExercises } from './routineBody';
import Segmented from './Segmented';
import Skeleton from './Skeleton';
import { DAYS, EQUIPMENT, GOALS, splitFor } from './splits';
import { AboutFields, Picks, StepBar, StepFoot, StepTitle, TargetNumbers } from './Steps';
import TargetNote from './TargetNote';
import targets from './targets';
import { aboutDone, toKg, weightUnit } from './units';
import useLoad from './useLoad';
import useSteps from './useSteps';
import useSubmit from './useSubmit';
import useToday from './useToday';
import { t } from './text';

// What each training goal (splits.js) means: its line, and the calorie goal to go with it (targets.js)
const ABOUT_GOAL = {
  muscle: [t('firstDay.moreSetsAndALittle'), 'lean_bulk'],
  strength: [t('firstDay.heavierWeightsForFewerReps'), 'maintain'],
  fat: [t('firstDay.eatALittleLessAnd'), 'lose'],
};
// Days a week trained -> the activity level (targets.js) that covers them
const ACTIVITY = { 2: 2, 3: 3, 4: 3, '5-6': 4 };

// "3 to 4 sets of 8 to 12", from a goal's main and other lifts
function setsText([, , [sets, reps], [otherSets, otherReps]]) {
  const range = (a, b) =>
    a === b ? a : t('firstDay.to', { min: Math.min(a, b), max: Math.max(a, b) });
  return t('firstDay.setsOf', { range: range(sets, otherSets), range2: range(reps, otherReps) });
}

// A new member's first visit, in place of an empty dashboard: a goal and how they train make a
// ready-made plan, and a few answers a calorie target. Nothing is saved until the last step.
// `profile`: from the API, with the date of birth given at sign-up. onDone(changed): finished, or left for
// later; whether anything was saved
export default function FirstDay({ token, profile, onDone }) {
  const { step, goTo, back, leaveSteps } = useSteps('firstDay');
  const unit = weightUnit();
  const today = useToday();
  const [goal, setGoal] = useState(null);
  const [days, setDays] = useState('3');
  const [equipment, setEquipment] = useState('gym');
  const [about, setAbout] = useState({ weight: '', height: '', sex: '' });
  const [skipped, setSkipped] = useState(false); // About you
  const { data: loaded, error } = useLoad(() => loadLibrary(token), [token], 'library');
  const [kept] = useState(() => keptExercises(userIdOf(token)));
  const library = loaded ?? kept;
  // Already added when a later one failed: trying again adds only the rest
  const [added, setAdded] = useState([]);
  const { loading, message, run } = useSubmit();

  // Where two splits fit, the first: Ready-made plans on the Workout page has them all
  const [, daysLabel, splits] = DAYS.find(([id]) => id === days);
  const [splitId, splitName] = splits[0];
  const trainFor = goal ?? 'muscle'; // skipped: the usual sets and reps
  const plan = library ? splitFor(trainFor, splitId, library, equipment === 'bodyweight') : [];
  const health = {
    goal: goal ? ABOUT_GOAL[goal][1] : 'maintain', // skipped: neither more food nor less
    birthDate: profile?.birthDate ?? null,
    sex: about.sex || null,
    heightCm: Number(about.height),
    weightKg: toKg(Number(about.weight), unit),
    activity: ACTIVITY[days],
    kcalTarget: null,
    proteinTargetG: null,
    carbsTargetG: null,
    fatTargetG: null,
  };
  const target = !skipped && aboutDone(about) ? targets(health) : null;
  const ready = { 1: goal, 2: true, 3: target, 4: plan.length > 0 }[step];

  function leave(changed) {
    leaveSteps();
    onDone(changed);
  }

  function handleSubmit(event) {
    event.preventDefault();
    if (step < 4) {
      setSkipped(false);
      return goTo(step + 1);
    }
    run(async () => {
      if (target) await saveFirstTargets(token, { ...health, today }, profile);
      // One at a time, in order, so they're listed as the plan shows them
      for (const r of plan) {
        if (added.includes(r.name)) continue;
        await createRoutine(token, {
          name: r.name,
          exercises: routineExercises(r.exercises, unit),
        });
        setAdded((names) => [...names, r.name]);
      }
      leave(true);
    });
  }

  // On without an answer: the plan and the target then go by the usual one
  function skip() {
    if (step === 1) setGoal(null);
    if (step === 2) {
      setDays('3');
      setEquipment('gym');
    }
    setSkipped(step === 3);
    goTo(step + 1);
  }

  // At the top and at the bottom, wherever they look for a way out
  const later = (
    <button className="ghost-btn" type="button" onClick={() => leave(added.length > 0)}>
      {t('firstDay.doThisLater')}
    </button>
  );
  const title = (text) => (
    <StepTitle tag="h1" className="page-title" id="first-step" key={step} focus={step > 1}>
      {text}
    </StepTitle>
  );

  return (
    <>
      <header className="nav first-nav">
        <Brand />
        <div className="nav-right">{later}</div>
      </header>
      <main className="admin-content first-day">
        <form onSubmit={handleSubmit}>
          <StepBar step={step} of={4} />
          {step === 1 && (
            <>
              {title(t('firstDay.whatDoYouWantTo'))}
              <Picks
                name="first-goal"
                labelledBy="first-step"
                options={GOALS.map(([id, label]) => [id, label, ABOUT_GOAL[id][0]])}
                value={goal}
                onPick={setGoal}
              />
            </>
          )}
          {step === 2 && (
            <>
              {title(t('firstDay.howDoYouTrain'))}
              <Segmented
                legend={t('firstDay.daysAWeek')}
                name="first-days"
                options={DAYS.map(([id]) => [id, id.replace('-', '–')])}
                value={days}
                onChange={setDays}
              />
              <Segmented
                legend={t('firstDay.where')}
                name="first-equipment"
                options={EQUIPMENT}
                value={equipment}
                onChange={setEquipment}
              />
              <section className="card" role="status">
                <h2 className="card-title">{splitName}</h2>
                <p className="row-sub">{plan.map((r) => r.name).join(', ')}</p>
              </section>
            </>
          )}
          {step === 3 && (
            <>
              {title(t('firstDay.aboutYou'))}
              <p className="row-sub step-lead">{t('firstDay.forADailyCalorieTarget')}</p>
              <AboutFields about={about} onChange={setAbout} />
            </>
          )}
          {step === 4 && (
            <>
              {title(t('firstDay.yourPlanIsReady'))}
              <section className="card hero" aria-labelledby="first-plan">
                <h2 id="first-plan" className="card-title">
                  {splitName}
                </h2>
                <p className="row-sub">
                  {t('firstDay.aWeek', {
                    days: daysLabel,
                    sets: setsText(GOALS.find(([id]) => id === trainFor)),
                  })}
                </p>
                {plan.length > 0 ? (
                  <ul className="first-plan">
                    {plan.map((r) => (
                      <li key={r.name}>
                        <strong>{r.name}</strong>
                        <span className="row-sub">{r.exercises.map((e) => e.name).join(', ')}</span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <>
                    <ErrorMsg>{error}</ErrorMsg>
                    {!error && <Skeleton lines={6} />}
                  </>
                )}
              </section>
              <section className="card" aria-labelledby="first-calories">
                <h2 id="first-calories" className="card-title">
                  {t('firstDay.calories')}
                </h2>
                {target ? (
                  <>
                    <TargetNumbers target={target} />
                    <TargetNote target={target} />
                    <p className="row-sub step-note">{t('firstDay.anEstimateFromYourAnswers')}</p>
                  </>
                ) : (
                  <p className="row-sub">{t('firstDay.noTargetYetYouCan')}</p>
                )}
              </section>
            </>
          )}
          <ErrorMsg>{message}</ErrorMsg>
          <StepFoot onBack={step > 1 ? back : undefined} disabled={loading || !ready}>
            {step < 4
              ? t('firstDay.next')
              : loading
                ? t('firstDay.saving')
                : t('firstDay.startWithThisPlan')}
          </StepFoot>
          {step < 4 && (
            <button className="link-btn" type="button" onClick={skip}>
              {t('firstDay.skipThisStep')}
            </button>
          )}
          {step === 4 && <p className="row-sub first-end">{t('firstDay.youCanChangeAllOf')}</p>}
          {later}
        </form>
      </main>
    </>
  );
}
