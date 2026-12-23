import { useState } from 'react';
import { createRoutine, saveHealth } from './api';
import Brand from './Brand';
import ErrorMsg from './ErrorMsg';
import { keptExercises, loadLibrary } from './exerciseCache';
import { userIdOf } from './outbox';
import { routineExercises } from './routineBody';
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

// What each training goal (splits.js) means: its line, and the calorie goal to go with it (targets.js)
const ABOUT_GOAL = {
  muscle: ['More sets, and a little more food than you burn', 'lean_bulk'],
  strength: ['Heavier weights for fewer reps', 'maintain'],
  fat: ['Eat a little less, and lift to keep your muscle', 'lose'],
};
// Days a week trained -> the activity level (targets.js) that covers them
const ACTIVITY = { 2: 2, 3: 3, 4: 3, '5-6': 4 };

// "3 to 4 sets of 8 to 12", from a goal's main and other lifts
function setsText([, , [sets, reps], [otherSets, otherReps]]) {
  const range = (a, b) => (a === b ? a : `${Math.min(a, b)} to ${Math.max(a, b)}`);
  return `${range(sets, otherSets)} sets of ${range(reps, otherReps)}`;
}

// A new member's first visit, in place of an empty dashboard: a goal and how they train make a
// ready-made plan, and a few answers a calorie target. Nothing is saved until the last step.
// `profile`: from the API, with the date of birth given at sign-up. onDone(changed): finished, or left for
// later; whether anything was saved
export default function FirstDay({ token, profile, onDone }) {
  const { step, goTo, back } = useSteps('firstDay');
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
  const plan = library
    ? splitFor(goal ?? 'muscle', splitId, library, equipment === 'bodyweight')
    : [];
  const health = {
    goal: goal && ABOUT_GOAL[goal][1],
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
    // Off the steps' place in history, so Back doesn't go through them again
    if (step > 1) window.history.go(1 - step);
    onDone(changed);
  }

  function handleSubmit(event) {
    event.preventDefault();
    if (step < 4) {
      setSkipped(false);
      return goTo(step + 1);
    }
    run(async () => {
      if (target) await saveHealth(token, { ...health, today });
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

  const title = (text) => (
    <StepTitle tag="h1" className="page-title" id="first-step" key={step} focus={step > 1}>
      {text}
    </StepTitle>
  );
  const segmented = (legend, name, options, value, set) => (
    <fieldset className="field">
      <legend>{legend}</legend>
      <div className="segmented">
        {options.map(([id, label]) => (
          <label key={id}>
            <input
              type="radio"
              name={name}
              value={id}
              checked={value === id}
              onChange={() => set(id)}
            />
            {label}
          </label>
        ))}
      </div>
    </fieldset>
  );

  return (
    <>
      <header className="nav first-nav">
        <Brand />
        <div className="nav-right">
          <button className="ghost-btn" type="button" onClick={() => leave(added.length > 0)}>
            Do this later
          </button>
        </div>
      </header>
      <main className="admin-content first-day">
        <form onSubmit={handleSubmit}>
          <StepBar step={step} of={4} />
          {step === 1 && (
            <>
              {title('What do you want to do?')}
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
              {title('How do you train?')}
              {segmented(
                'Days a week',
                'first-days',
                DAYS.map(([id]) => [id, id.replace('-', '–')]),
                days,
                setDays,
              )}
              {segmented('Where', 'first-equipment', EQUIPMENT, equipment, setEquipment)}
              <section className="card" role="status">
                <h2 className="card-title">{splitName}</h2>
                <p className="row-sub">{plan.map((r) => r.name).join(', ')}</p>
              </section>
            </>
          )}
          {step === 3 && (
            <>
              {title('About you')}
              <p className="row-sub step-lead">
                For a daily calorie target. Skip it if you only want to log workouts.
              </p>
              <AboutFields about={about} onChange={setAbout} />
            </>
          )}
          {step === 4 && (
            <>
              {title('Your plan is ready')}
              <section className="card hero" aria-labelledby="first-plan">
                <h2 id="first-plan" className="card-title">
                  {splitName}
                </h2>
                <p className="row-sub">
                  {daysLabel} a week, {setsText(GOALS.find(([id]) => id === goal))}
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
                  Calories
                </h2>
                {target ? (
                  <>
                    <TargetNumbers target={target} />
                    <TargetNote target={target} />
                    <p className="row-sub step-note">
                      An estimate from your answers, not medical advice.
                    </p>
                  </>
                ) : (
                  <p className="row-sub">
                    No target yet. You can set one on the Calories page whenever you like.
                  </p>
                )}
              </section>
            </>
          )}
          <ErrorMsg>{message}</ErrorMsg>
          <StepFoot onBack={step > 1 ? back : undefined} disabled={loading || !ready}>
            {step < 4 ? 'Next' : loading ? 'Saving…' : 'Start with this plan'}
          </StepFoot>
          {step === 3 && (
            <button
              className="link-btn"
              type="button"
              onClick={() => {
                setSkipped(true);
                goTo(4);
              }}
            >
              Skip this step
            </button>
          )}
          {step === 4 && <p className="row-sub first-end">You can change all of it later.</p>}
        </form>
      </main>
    </>
  );
}
