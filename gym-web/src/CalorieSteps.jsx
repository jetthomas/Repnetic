import { useState } from 'react';
import { BirthField, KcalField } from './CalorieFields';
import ErrorMsg from './ErrorMsg';
import saveFirstTargets from './firstTargets';
import { numberOrNull } from './numberInput';
import { AboutFields, Picks, StepBar, StepFoot, StepTitle, TargetNumbers } from './Steps';
import TargetNote from './TargetNote';
import targets, { ACTIVITIES, GOALS, kcalCheck } from './targets';
import { aboutDone, fromKg, toKg, weightUnit } from './units';
import useSteps from './useSteps';
import useSubmit from './useSubmit';
import { t } from './text';

// "Light: exercise 1 to 3 days a week" -> its two lines
const LEVELS = ACTIVITIES.map((level, i) => {
  const [title, sub] = level.split(/\s*[:：]\s*/); // ： in Chinese and Japanese
  return [i + 1, title, sub[0].toUpperCase() + sub.slice(1)];
});

// The calorie target, set up for the first time: a goal, about you, how active, then the number.
// Changing it later is one page (ProfileForm.jsx). `profile`: what's known already, a date of birth
// at least, or null
export default function CalorieSteps({ token, profile, today, onSaved }) {
  const { step, goTo, back, leaveSteps } = useSteps('calorieStep');
  const [opened] = useState(profile);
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
      const typed = {
        ...answers,
        kcalTarget: own === null ? null : Number(own),
        // Only a weight typed here is a weigh-in, as in ProfileForm.jsx
        today: about.weight !== shownWeight ? today : null,
      };
      await saveFirstTargets(token, typed, opened);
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
          {title(t('calorieSteps.whatsYourGoal'))}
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
          {title(t('calorieSteps.aboutYou'))}
          <p className="row-sub step-lead">{t('calorieSteps.adminsCantSeeAnyOf')}</p>
          <AboutFields about={about} onChange={setAbout}>
            <BirthField
              value={birthDate}
              onChange={setBirthDate}
              hint={
                birthDate !== '' && birthDate === profile?.birthDate
                  ? t('calorieSteps.fromWhenYouSignedUp')
                  : null
              }
            />
          </AboutFields>
        </>
      )}
      {step === 3 && (
        <>
          {title(t('calorieSteps.howActiveAreYou'))}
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
          {title(t('calorieSteps.yourDailyTarget'))}
          {own === null && estimate ? (
            <>
              <TargetNumbers target={estimate} />
              <TargetNote target={estimate} />
              <p className="row-sub step-note">{t('calorieSteps.anEstimateFromYourAnswers')}</p>
            </>
          ) : (
            <KcalField
              id="own-target"
              label={t('calorieSteps.dailyCalories')}
              value={own ?? ''}
              onChange={setOwn}
            />
          )}
        </>
      )}
      <ErrorMsg>{message}</ErrorMsg>
      {/* From About you too: a target needs none of those answers */}
      {(step === 2 || step === 4) &&
        (step === 4 && own !== null ? (
          estimate && (
            <button className="link-btn" type="button" onClick={() => setOwn(null)}>
              {t('calorieSteps.useTheEstimate')}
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
            {t('calorieSteps.useMyOwnNumber')}
          </button>
        ))}
      <StepFoot onBack={step > 1 ? back : undefined} disabled={loading || !ready}>
        {step < 4
          ? t('calorieSteps.next')
          : loading
            ? t('calorieSteps.saving')
            : t('calorieSteps.save')}
      </StepFoot>
    </form>
  );
}
