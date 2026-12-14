import { useState } from 'react';
import { deleteHealth, saveHealth } from './api';
import ConfirmDialog from './ConfirmDialog';
import ErrorMsg from './ErrorMsg';
import Field from './Field';
import { decimal, digits, rangeCheck } from './numberInput';
import targets from './targets';
import { bodyWeightCheck, fromKg, toKg, weightUnit } from './units';
import useSubmit from './useSubmit';

// '' -> null, '80' -> 80
const number = (text) => (text === '' ? null : Number(text));

const GOALS = [
  ['lose', 'Lose weight'],
  ['maintain', 'Maintain'],
  ['lean_bulk', 'Lean bulk'],
  ['bulk', 'Bulk'],
];

// The questions behind the calorie target. Every one can be left blank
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
  const [deleting, setDeleting] = useState(false);
  const { loading, message, run } = useSubmit();

  const answers = {
    goal,
    birthDate: birthDate || null,
    sex: sex || null,
    heightCm: number(height),
    weightKg: weight === '' ? null : toKg(Number(weight), unit),
    activity: number(activity),
    kcalTarget: number(own),
    proteinTargetG: number(protein),
    carbsTargetG: number(carbs),
    fatTargetG: number(fat),
  };
  const target = targets(answers);
  const ownMacros = [protein, carbs, fat].every((g) => g !== '');
  // One or two of them: the API takes all three or none
  const someMacros = !ownMacros && [protein, carbs, fat].some((g) => g !== '');
  // All three, but making too few or too many calories for the API
  const macroKcal = ownMacros && !(target?.kcal >= 800 && target?.kcal <= 10_000);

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
        {/* Radio buttons drawn as one segmented bar */}
        <fieldset className="field span-2">
          <legend>Goal</legend>
          <div className="segmented">
            {GOALS.map(([value, label]) => (
              <label key={value}>
                <input
                  type="radio"
                  name="goal"
                  value={value}
                  checked={goal === value}
                  onChange={() => setGoal(value)}
                />
                {label}
              </label>
            ))}
          </div>
        </fieldset>
        <Field
          id="weight"
          label={`Weight (${unit})`}
          {...bodyWeightCheck(weight, unit)}
          inputMode="decimal"
          value={weight}
          onChange={decimal(setWeight)}
        />
        <Field
          id="height"
          label="Height (cm)"
          {...rangeCheck(height, 50, 272, 'Height must be 50 to 272 cm.')}
          inputMode="decimal"
          value={height}
          onChange={decimal(setHeight)}
        />
        <div className="field">
          <label htmlFor="birth-date">Date of birth</label>
          <input
            id="birth-date"
            type="date"
            max={today}
            value={birthDate}
            onChange={(e) => setBirthDate(e.target.value)}
          />
        </div>
        <div className="field">
          <label htmlFor="sex">Sex</label>
          <select
            id="sex"
            className="role-select"
            value={sex}
            onChange={(e) => setSex(e.target.value)}
          >
            <option value="">Prefer not to say</option>
            <option value="female">Female</option>
            <option value="male">Male</option>
          </select>
        </div>
        <div className="field span-2">
          <label htmlFor="activity">Activity level</label>
          <select
            id="activity"
            className="role-select"
            value={activity}
            onChange={(e) => setActivity(e.target.value)}
          >
            <option value="">Choose…</option>
            <option value="1">Sedentary: desk job, little exercise</option>
            <option value="2">Light: exercise 1 to 3 days a week</option>
            <option value="3">Moderate: exercise 3 to 5 days a week</option>
            <option value="4">Active: exercise 6 to 7 days a week</option>
            <option value="5">Very active: physical job plus training</option>
          </select>
        </div>
        <Field
          id="own-target"
          className="field span-2"
          label="Or set your own daily calories"
          {...rangeCheck(own, 800, 10_000, 'A calorie target must be 800 to 10,000.')}
          inputMode="numeric"
          value={own}
          onChange={digits(setOwn)}
        />
        <fieldset className="field span-2">
          <legend>Or set your own macros</legend>
          <div className="field-pair">
            {[
              ['own-protein', 'Protein (g)', protein, setProtein],
              ['own-carbs', 'Carbs (g)', carbs, setCarbs],
              ['own-fat', 'Fat (g)', fat, setFat],
            ].map(([id, label, value, set]) => (
              <Field
                key={id}
                id={id}
                label={label}
                {...rangeCheck(value, 0, 1000, 'Must be 1,000 g or less.')}
                inputMode="numeric"
                value={value}
                onChange={digits(set)}
              />
            ))}
          </div>
        </fieldset>
      </div>
      <div className="estimate" role="status">
        {someMacros ? (
          <p className="row-sub">Fill in protein, carbs and fat, or leave all three blank.</p>
        ) : macroKcal ? (
          <p className="field-error">Your macros must come to 800 to 10,000 calories.</p>
        ) : target ? (
          <>
            <p className="eyebrow">Your target</p>
            <p className="estimate-value">
              {target.kcal.toLocaleString()} <span>kcal a day.</span>
            </p>
            <p className="row-sub">
              {ownMacros
                ? 'From your own macros: 4 kcal a gram of protein or carbs, 9 of fat.'
                : own
                  ? 'Your own number.'
                  : 'An estimate; adjust it if your weight is not moving the way you want.'}
            </p>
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
          disabled={loading || !target || someMacros || macroKcal}
        >
          {loading ? 'Saving…' : 'Save'}
        </button>
      </div>
      {profile && (
        <div className="form-danger">
          <button
            className="outline-btn danger"
            type="button"
            onClick={() => setDeleting(true)}
            disabled={loading}
          >
            Delete my health data
          </button>
        </div>
      )}
      {deleting && (
        <ConfirmDialog
          title="Delete your health data?"
          body="Your answers, your weight log, your measurements, your water log, your saved meals and every food entry are deleted for good."
          confirmLabel="Delete"
          danger
          onConfirm={() => {
            setDeleting(false);
            run(async () => {
              await deleteHealth(token);
              onSaved();
            });
          }}
          onCancel={() => setDeleting(false)}
        />
      )}
    </form>
  );
}
