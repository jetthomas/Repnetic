import { useState } from 'react';
import { getHealth, saveHealth } from './api';
import {
  ActivityField,
  BirthField,
  GoalField,
  HeightField,
  KcalField,
  MacroFields,
  SexField,
  WeightField,
} from './CalorieFields';
import DeleteHealthData from './DeleteHealthData';
import ErrorMsg from './ErrorMsg';
import { numberOrNull } from './numberInput';
import TargetNote from './TargetNote';
import targets, { ownMacros } from './targets';
import { fromKg, toKg, weightUnit } from './units';
import useSubmit from './useSubmit';
import { LOCALE, t } from './text';

// The questions behind the calorie target, to change it. Every one can be left blank. Setting it up
// is in steps (CalorieSteps.jsx)
export default function ProfileForm({ token, profile, today, onSaved, onCancel }) {
  const [goal, setGoal] = useState(profile?.goal ?? 'maintain');
  const [birthDate, setBirthDate] = useState(profile?.birthDate ?? '');
  const [sex, setSex] = useState(profile?.sex ?? '');
  const [height, setHeight] = useState(String(profile?.heightCm ?? ''));
  // Typed in the unit picked in Settings; the API and the calorie maths take kg
  const unit = weightUnit();
  // The latest weight already logged, as the box first shows it
  const shownWeight = profile?.weightKg == null ? '' : String(fromKg(profile.weightKg, unit));
  const [weight, setWeight] = useState(shownWeight);
  const [activity, setActivity] = useState(String(profile?.activity ?? ''));
  const [own, setOwn] = useState(String(profile?.kcalTarget ?? ''));
  // Or their own macros in grams, which then make the calories: all three, or none
  const [protein, setProtein] = useState(String(profile?.proteinTargetG ?? ''));
  const [carbs, setCarbs] = useState(String(profile?.carbsTargetG ?? ''));
  const [fat, setFat] = useState(String(profile?.fatTargetG ?? ''));
  const { loading, message, run } = useSubmit();
  // The profile whose targets are in the boxes, to tell if their PT, or another device, has set others since
  const [opened, setOpened] = useState(profile);
  async function showNewTargets() {
    const now = await getHealth(token);
    setOpened(now);
    setGoal(now.goal ?? 'maintain');
    setOwn(String(now.kcalTarget ?? ''));
    setProtein(String(now.proteinTargetG ?? ''));
    setCarbs(String(now.carbsTargetG ?? ''));
    setFat(String(now.fatTargetG ?? ''));
  }

  const answers = {
    goal,
    birthDate: birthDate || null,
    sex: sex || null,
    heightCm: numberOrNull(height),
    weightKg: weight === '' ? null : toKg(Number(weight), unit),
    activity: numberOrNull(activity),
    kcalTarget: numberOrNull(own),
    proteinTargetG: numberOrNull(protein),
    carbsTargetG: numberOrNull(carbs),
    fatTargetG: numberOrNull(fat),
  };
  const target = targets(answers);
  const macros = ownMacros(answers);

  function handleSubmit(event) {
    event.preventDefault();
    run(async () => {
      // `today` files the weight under the member's own date. Only a weight typed here is a weigh-in:
      // left as it was, it's an old one, and sending `today` would copy it to today in the weight log
      try {
        await saveHealth(
          token,
          { ...answers, today: weight !== shownWeight ? today : null },
          opened,
        );
      } catch (err) {
        if (err.status === 409) await showNewTargets();
        throw err;
      }
      onSaved();
    });
  }

  return (
    <form className="card profile-form" onSubmit={handleSubmit}>
      <h2 className="card-title">{t('profileForm.yourCalorieTarget')}</h2>
      <p className="row-sub">{t('profileForm.usedOnlyToEstimateYour')}</p>
      <div className="form-grid">
        <GoalField value={goal} onChange={setGoal} />
        <WeightField id="weight" unit={unit} value={weight} onChange={setWeight} />
        <HeightField id="height" value={height} onChange={setHeight} />
        <BirthField value={birthDate} onChange={setBirthDate} />
        <SexField id="sex" value={sex} onChange={setSex} />
        <ActivityField id="activity" value={activity} onChange={setActivity} />
        <KcalField
          id="own-target"
          className="field span-2"
          label={t('profileForm.orSetYourOwnDaily')}
          value={own}
          onChange={setOwn}
        />
        <MacroFields
          legend={t('profileForm.orSetYourOwnMacros')}
          macros={[
            ['own-protein', t('profileForm.proteinG'), protein, setProtein],
            ['own-carbs', t('profileForm.carbsG'), carbs, setCarbs],
            ['own-fat', t('profileForm.fatG'), fat, setFat],
          ]}
        />
      </div>
      <div className="estimate" role="status">
        {macros.some ? (
          <p className="row-sub">{t('profileForm.fillInProteinCarbsAnd')}</p>
        ) : macros.bad ? (
          <p className="field-error">{t('profileForm.yourMacrosMustComeTo')}</p>
        ) : target ? (
          <>
            <p className="eyebrow">{t('profileForm.yourTarget')}</p>
            <p className="estimate-value">
              {target.kcal.toLocaleString(LOCALE)} <span>{t('profileForm.kcalADay')}</span>
            </p>
            <p className="row-sub">
              {macros.all
                ? t('profileForm.fromYourOwnMacros4')
                : own
                  ? t('profileForm.yourOwnNumber')
                  : t('profileForm.anEstimateAdjustItIf')}
            </p>
            <TargetNote target={target} />
            <p className="row-sub">{t('profileForm.aGeneralGuideNotMedical')}</p>
          </>
        ) : (
          <p className="row-sub">{t('profileForm.fillInWeightHeightDate')}</p>
        )}
      </div>
      <ErrorMsg>{message}</ErrorMsg>
      <div className="form-buttons">
        {profile && (
          <button className="outline-btn wide" type="button" onClick={onCancel}>
            {t('profileForm.cancel')}
          </button>
        )}
        <button
          className="login-btn"
          type="submit"
          disabled={loading || !target || macros.some || macros.bad}
        >
          {loading ? t('profileForm.saving') : t('profileForm.save')}
        </button>
      </div>
      {profile && <DeleteHealthData token={token} onDeleted={onSaved} />}
    </form>
  );
}
