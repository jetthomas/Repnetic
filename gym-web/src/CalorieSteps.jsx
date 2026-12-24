import { useState } from 'react';
import { saveHealth } from './api';
import { bornCheck } from './birthDate';
import { BirthField, KcalField } from './CalorieFields';
import ErrorMsg from './ErrorMsg';
import { numberOrNull } from './numberInput';
import { AboutFields, Picks, StepBar, StepFoot, StepTitle, TargetNumbers } from './Steps';
import TargetNote from './TargetNote';
import targets, { ACTIVITIES, GOALS, kcalCheck } from './targets';
import { aboutDone, fromKg, toKg, weightUnit } from './units';
import useSteps from './useSteps';
import useSubmit from './useSubmit';

// "Light: exercise 1 to 3 days a week" -> its two lines
const LEVELS = ACTIVITIES.map((level, i) => {
  const [title, sub] = level.split(': ');
  return [i + 1, title, sub[0].toUpperCase() + sub.slice(1)];
});

// The calorie target, set up for the first time: a goal, about you, how active, then the number.
// Changing it later is one page (ProfileForm.jsx). `profile`: what's known already, a date of birth
// at least, or null
export default function CalorieSteps({ token, profile, today, onSaved }) {
  const { step, goTo, back, leaveSteps } = useSteps('calorieStep');
  const unit = weightUnit();
  const [goal, setGoal] = useState(profile?.goal ?? null);
  const [birthDate, setBirthDate] = useState(profile?.birthDate ?? '');
  // The latest weight already logged, as the box first shows it
  const shownWeight = profile?.weightKg == null ? '' : String(fromKg(profile.weightKg, unit));
  const [about, setAbout] = useState({
    weight: shownWeight,
    height: String(profile?.heightCm ?? ''),
    sex: profile?.sex ?? '',
  });
  const [activity, setActivity] = useState(profile?.activity ?? null);
  const [own, setOwn] = useState(null); // their own number as typed, or null for the estimate
  const { loading, message, run } = useSubmit();

  const answers = {
    goal,
    birthDate: birthDate || null,
    sex: about.sex || null,
    heightCm: numberOrNull(about.height),
    weightKg: about.weight === '' ? null : toKg(Number(about.weight), unit),
    activity,
    kcalTarget: null,
    proteinTargetG: null,
    carbsTargetG: null,
    fatTargetG: null,
  };
  const estimate = targets(answers);
  const ready = {
    1: goal,
    2: aboutDone(about) && birthDate,
    3: activity,
    4: own === null ? estimate : own !== '' && !kcalCheck(own).error,
  }[step];

  function handleSubmit(event) {
    event.preventDefault();
    if (step < 4) return goTo(step + 1);
    run(async () => {
      await saveHealth(token, {
        ...answers,
        kcalTarget: own === null ? null : Number(own),
        // Only a weight typed here is a weigh-in, as in ProfileForm.jsx
        today: about.weight !== shownWeight ? today : null,
      });
      leaveSteps();
      onSaved();
    });
  }

  const title = (text) => (
    <StepTitle tag="h2" className="step-title" id="calorie-step" key={step} focus={step > 1}>
      {text}
    </StepTitle>
  );

  return (
    <form className="card" onSubmit={handleSubmit}>
      <StepBar step={step} of={4} />
      {step === 1 && (
        <>
          {title('What’s your goal?')}
          <Picks
            name="goal"
            labelledBy="calorie-step"
            options={GOALS}
            value={goal}
            onPick={setGoal}
          />
        </>
      )}
      {step === 2 && (
        <>
          {title('About you')}
          <p className="row-sub step-lead">Admins can&apos;t see any of your answers.</p>
          <AboutFields about={about} onChange={setAbout}>
            <BirthField
              id="birth-date"
              check={bornCheck(birthDate, today)}
              value={birthDate}
              onChange={setBirthDate}
            >
              {birthDate !== '' && birthDate === profile?.birthDate && (
                <p className="row-sub">From when you signed up.</p>
              )}
            </BirthField>
          </AboutFields>
        </>
      )}
      {step === 3 && (
        <>
          {title('How active are you?')}
          <Picks
            name="activity"
            labelledBy="calorie-step"
            options={LEVELS}
            value={activity}
            onPick={setActivity}
          />
        </>
      )}
      {step === 4 && (
        <>
          {title('Your daily target')}
          {own === null && estimate ? (
            <>
              <TargetNumbers target={estimate} />
              <TargetNote target={estimate} />
              <p className="row-sub step-note">
                An estimate from your answers, not medical advice.
              </p>
            </>
          ) : (
            <KcalField id="own-target" label="Daily calories" value={own ?? ''} onChange={setOwn} />
          )}
        </>
      )}
      <ErrorMsg>{message}</ErrorMsg>
      {/* From About you too: a target needs none of those answers */}
      {(step === 2 || step === 4) &&
        (step === 4 && own !== null ? (
          estimate && (
            <button className="link-btn" type="button" onClick={() => setOwn(null)}>
              Use the estimate
            </button>
          )
        ) : (
          <button
            className="link-btn"
            type="button"
            onClick={() => {
              setOwn(estimate ? String(estimate.kcal) : '');
              if (step === 2) goTo(4);
            }}
          >
            Use my own number
          </button>
        ))}
      <StepFoot onBack={step > 1 ? back : undefined} disabled={loading || !ready}>
        {step < 4 ? 'Next' : loading ? 'Saving…' : 'Save'}
      </StepFoot>
    </form>
  );
}
