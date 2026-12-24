import { useState } from 'react';
import { saveHealth } from './api';
import { bornCheck } from './birthDate';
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
      await saveHealth(token, { ...answers, today: weight !== shownWeight ? today : null });
      onSaved();
    });
  }

  return (
    <form className="card profile-form" onSubmit={handleSubmit}>
      <h2 className="card-title">Your calorie target</h2>
      <p className="row-sub">
        Used only to estimate your calories. Admins can't see any of it, and every answer is
        optional.
      </p>
      <div className="form-grid">
        <GoalField value={goal} onChange={setGoal} />
        <WeightField id="weight" unit={unit} value={weight} onChange={setWeight} />
        <HeightField id="height" value={height} onChange={setHeight} />
        <BirthField
          id="birth-date"
          check={bornCheck(birthDate, today)}
          value={birthDate}
          onChange={setBirthDate}
        />
        <SexField id="sex" value={sex} onChange={setSex} />
        <ActivityField id="activity" value={activity} onChange={setActivity} />
        <KcalField
          id="own-target"
          className="field span-2"
          label="Or set your own daily calories"
          value={own}
          onChange={setOwn}
        />
        <MacroFields
          legend="Or set your own macros"
          macros={[
            ['own-protein', 'Protein (g)', protein, setProtein],
            ['own-carbs', 'Carbs (g)', carbs, setCarbs],
            ['own-fat', 'Fat (g)', fat, setFat],
          ]}
        />
      </div>
      <div className="estimate" role="status">
        {macros.some ? (
          <p className="row-sub">Fill in protein, carbs and fat, or leave all three blank.</p>
        ) : macros.bad ? (
          <p className="field-error">Your macros must come to 800 to 10,000 calories.</p>
        ) : target ? (
          <>
            <p className="eyebrow">Your target</p>
            <p className="estimate-value">
              {target.kcal.toLocaleString()} <span>kcal a day.</span>
            </p>
            <p className="row-sub">
              {macros.all
                ? 'From your own macros: 4 kcal a gram of protein or carbs, 9 of fat.'
                : own
                  ? 'Your own number.'
                  : 'An estimate; adjust it if your weight is not moving the way you want.'}
            </p>
            <TargetNote target={target} />
            <p className="row-sub">
              A general guide, not medical advice. Check with a doctor before a big change to how
              you eat.
            </p>
          </>
        ) : (
          <p className="row-sub">
            Fill in weight, height, date of birth and activity level for an estimate, or type your
            own calories or macros.
          </p>
        )}
      </div>
      <ErrorMsg>{message}</ErrorMsg>
      <div className="form-buttons">
        {profile && (
          <button className="outline-btn wide" type="button" onClick={onCancel}>
            Cancel
          </button>
        )}
        <button
          className="login-btn"
          type="submit"
          disabled={loading || !target || macros.some || macros.bad}
        >
          {loading ? 'Saving…' : 'Save'}
        </button>
      </div>
      {profile && <DeleteHealthData token={token} onDeleted={onSaved} />}
    </form>
  );
}
