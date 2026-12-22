import { useState } from 'react';
import Field from './Field';
import { decimal, digits, rangeCheck } from './numberInput';
import { PlateCalculator } from './PlateSheet';
import { KIT } from './plates';
import { e1rm } from './progression';
import SegmentedNav from './SegmentedNav';
import TargetNote from './TargetNote';
import targets, { ACTIVITIES, GOALS } from './targets';
import { bodyWeightCheck, toKg, weightUnit } from './units';
import warmups from './warmups';
import usePageTitle from './usePageTitle';
import { dayKey } from './week';

const TOOLS = [
  { value: 'plates', label: 'Plates' },
  { value: 'max', label: 'One-rep max' },
  { value: 'warmup', label: 'Warm-up' },
  { value: 'calories', label: 'Calories' },
];

// The free calculators at /tools: no account, nothing sent anywhere. The maths is the app's own.
// member: signed in on this device, so no invitation to try the app
export default function Tools({ member = false }) {
  const [tool, setTool] = useState('plates');
  // Starts in the app's unit, but never changes it: a member's forms open in another tab would
  // read what they typed in the old unit as the new one
  const [unit, setUnit] = useState(weightUnit);
  usePageTitle('Free gym calculators: plates, one-rep max, warm-up, calories');

  return (
    <>
      <p className="row-sub tools-intro">
        Free, with no account. Work out the plates for a weight, your one-rep max, your warm-up sets
        and your daily calories.
      </p>
      <SegmentedNav
        className="admin-tabs"
        label="Calculators"
        sections
        items={TOOLS}
        value={tool}
        onChange={setTool}
      />
      <section className="card tools-card" aria-label={TOOLS.find((t) => t.value === tool).label}>
        <fieldset className="field tools-unit">
          <legend>Unit</legend>
          <div className="segmented">
            {['kg', 'lb'].map((u) => (
              <label key={u}>
                <input
                  type="radio"
                  name="unit"
                  value={u}
                  checked={unit === u}
                  onChange={() => setUnit(u)}
                />
                {u}
              </label>
            ))}
          </div>
        </fieldset>
        {/* key: a new unit starts the calculator afresh, so a weight typed in kg is never read as lb */}
        {tool === 'plates' && <PlateCalculator key={unit} unit={unit} />}
        {tool === 'max' && <OneRepMax key={unit} unit={unit} />}
        {tool === 'warmup' && <WarmUp key={unit} unit={unit} />}
        {tool === 'calories' && <Calories key={unit} unit={unit} />}
      </section>
      {!member && (
        <section className="card tools-cta">
          <h2 className="card-title">Keep track of it all</h2>
          <p className="row-sub">
            Repnetic logs every set, spots your PRs, and counts your calories in the same app. Free
            to start.
          </p>
          <a className="pill-btn filled" href="/">
            Try Repnetic free
          </a>
        </section>
      )}
    </>
  );
}

// Rounded to the nearest 0.5, as plates go
const half = (n) => Math.round(n * 2) / 2;

function OneRepMax({ unit }) {
  const [weight, setWeight] = useState('');
  const [reps, setReps] = useState('');
  const weightCheck = rangeCheck(weight, 0.5, 2000, `Weight must be 0.5 to 2,000 ${unit}.`);
  const repsCheck = rangeCheck(reps, 1, 30, 'Reps must be 1 to 30.');
  const ok = weight && reps && !weightCheck.error && !repsCheck.error;
  // One rep is the max itself; the formula (the app's, for PRs) is meant for more than one
  const max = ok && (Number(reps) === 1 ? Number(weight) : e1rm(Number(weight), Number(reps)));
  return (
    <>
      <div className="form-grid">
        <Field
          id="max-weight"
          label={`Weight lifted (${unit})`}
          {...weightCheck}
          inputMode="decimal"
          value={weight}
          onChange={decimal(setWeight)}
        />
        <Field
          id="max-reps"
          label="Reps"
          {...repsCheck}
          inputMode="numeric"
          value={reps}
          onChange={digits(setReps)}
        />
      </div>
      <div className="estimate" role="status">
        {max ? (
          <>
            <p className="eyebrow">Your estimated one-rep max</p>
            <p className="estimate-value">
              {half(max).toLocaleString()} <span>{unit}</span>
            </p>
            <dl className="tools-list">
              {[2, 3, 5, 8, 10, 12].map((n) => (
                <div key={n}>
                  <dt>{n} reps</dt>
                  <dd>
                    {half(max / (1 + n / 30)).toLocaleString()} {unit}
                  </dd>
                </div>
              ))}
            </dl>
            <p className="row-sub">
              Worked out with the Epley formula. Most accurate under 10 reps.
            </p>
          </>
        ) : (
          <p className="row-sub">Type a weight you lifted and how many reps you did.</p>
        )}
      </div>
    </>
  );
}

function WarmUp({ unit }) {
  const kit = KIT[unit];
  const [weight, setWeight] = useState('');
  const [bar, setBar] = useState(kit.bars[0]);
  const check = rangeCheck(weight, 1, 2000, `Weight must be 1 to 2,000 ${unit}.`);
  const sets = weight && !check.error ? warmups(Number(weight), bar, kit.plates) : null;
  return (
    <>
      <div className="form-grid">
        <Field
          id="warmup-weight"
          label={`Working weight (${unit})`}
          {...check}
          inputMode="decimal"
          value={weight}
          onChange={decimal(setWeight)}
        />
        <div className="field">
          <label htmlFor="warmup-bar">Bar</label>
          <select
            id="warmup-bar"
            className="role-select"
            value={bar}
            onChange={(e) => setBar(Number(e.target.value))}
          >
            {kit.bars.map((b) => (
              <option key={b} value={b}>
                {b} {unit}
              </option>
            ))}
          </select>
        </div>
      </div>
      <div className="estimate" role="status">
        {sets?.length ? (
          <>
            <p className="eyebrow">Your warm-up sets</p>
            <dl className="tools-list">
              {sets.map((s, i) => (
                <div key={i}>
                  <dt>Set {i + 1}</dt>
                  <dd>
                    {s.weight} {unit} × {s.reps}
                  </dd>
                </div>
              ))}
            </dl>
            <p className="row-sub">
              The empty bar, then 40%, 60% and 80% of your working weight, rounded down to what
              standard plates make.
            </p>
          </>
        ) : sets ? (
          <p className="row-sub">That&apos;s the bar alone, so no warm-up sets are needed.</p>
        ) : (
          <p className="row-sub">Type the weight of your first working set.</p>
        )}
      </div>
    </>
  );
}

function Calories({ unit }) {
  const [goal, setGoal] = useState('maintain');
  const [weight, setWeight] = useState('');
  const [height, setHeight] = useState('');
  const [birthDate, setBirthDate] = useState('');
  const [sex, setSex] = useState('');
  const [activity, setActivity] = useState('');
  const weightCheck = bodyWeightCheck(weight, unit);
  const heightCheck = rangeCheck(height, 50, 272, 'Height must be 50 to 272 cm.');
  const today = dayKey(new Date()); // the phone's own day, as everywhere else
  const target =
    !weightCheck.error &&
    !heightCheck.error &&
    birthDate < today &&
    targets({
      goal,
      sex,
      weightKg: weight && toKg(Number(weight), unit),
      heightCm: Number(height),
      birthDate,
      activity: Number(activity),
    });
  return (
    <>
      <div className="form-grid">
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
          id="cal-weight"
          label={`Weight (${unit})`}
          {...weightCheck}
          inputMode="decimal"
          value={weight}
          onChange={decimal(setWeight)}
        />
        <Field
          id="cal-height"
          label="Height (cm)"
          {...heightCheck}
          inputMode="decimal"
          value={height}
          onChange={decimal(setHeight)}
        />
        <div className="field">
          <label htmlFor="cal-birth">Date of birth</label>
          <input
            id="cal-birth"
            type="date"
            max={today}
            value={birthDate}
            onChange={(e) => setBirthDate(e.target.value)}
          />
        </div>
        <div className="field">
          <label htmlFor="cal-sex">Sex</label>
          <select
            id="cal-sex"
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
          <label htmlFor="cal-activity">Activity level</label>
          <select
            id="cal-activity"
            className="role-select"
            value={activity}
            onChange={(e) => setActivity(e.target.value)}
          >
            <option value="">Choose…</option>
            {ACTIVITIES.map((label, i) => (
              <option key={label} value={i + 1}>
                {label}
              </option>
            ))}
          </select>
        </div>
      </div>
      <div className="estimate" role="status">
        {target ? (
          <>
            <p className="eyebrow">Your daily target</p>
            <p className="estimate-value">
              {target.kcal.toLocaleString()} <span>kcal a day.</span>
            </p>
            <TargetNote target={target} />
            <dl className="tools-list">
              {[
                ['Protein', target.proteinG],
                ['Carbs', target.carbsG],
                ['Fat', target.fatG],
              ].map(([name, g]) => (
                <div key={name}>
                  <dt>{name}</dt>
                  <dd>{g} g</dd>
                </div>
              ))}
            </dl>
            <p className="row-sub">
              An estimate (the Mifflin-St Jeor formula). A general guide, not medical advice.
            </p>
          </>
        ) : (
          <p className="row-sub">
            Fill in weight, height, date of birth and activity level for an estimate.
          </p>
        )}
      </div>
    </>
  );
}
