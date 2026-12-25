import { useState } from 'react';
import {
  ActivityField,
  BirthField,
  GoalField,
  HeightField,
  SexField,
  WeightField,
} from './CalorieFields';
import Field from './Field';
import { decimal, digits, inBox, rangeCheck } from './numberInput';
import { BarSelect, PlateCalculator } from './PlateSheet';
import { KIT } from './plates';
import { e1rm } from './progression';
import Segmented from './Segmented';
import SegmentedNav from './SegmentedNav';
import TargetNote from './TargetNote';
import targets from './targets';
import { bodyWeightCheck, heightCheck, toKg, weightUnit } from './units';
import warmups from './warmups';
import usePageTitle from './usePageTitle';
import { dayKey } from './week';
import { LOCALE, num, t, TIMES } from './text';

const TOOLS = [
  { value: 'plates', label: t('tools.plates') },
  { value: 'max', label: t('tools.oneRepMax') },
  { value: 'warmup', label: t('tools.warmUp') },
  { value: 'calories', label: t('tools.calories') },
];

// The free calculators at /tools: no account, nothing sent anywhere. The maths is the app's own.
// member: signed in on this device, so no invitation to try the app
export default function Tools({ member = false }) {
  const [tool, setTool] = useState('plates');
  // Starts in the app's unit, but never changes it: a member's forms open in another tab would
  // read what they typed in the old unit as the new one
  const [unit, setUnit] = useState(weightUnit);
  usePageTitle(t('tools.freeGymCalculatorsPlatesOne'));

  return (
    <>
      <p className="row-sub explain tools-intro">{t('tools.freeWithNoAccountWork')}</p>
      <SegmentedNav
        className="admin-tabs"
        label={t('tools.calculators')}
        sections
        items={TOOLS}
        value={tool}
        onChange={setTool}
      />
      <section className="card tools-card" aria-label={TOOLS.find((t) => t.value === tool).label}>
        <Segmented
          className="field tools-unit"
          legend={t('tools.unit')}
          name="unit"
          options={[
            ['kg', 'kg'],
            ['lb', 'lb'],
          ]}
          value={unit}
          onChange={setUnit}
        />
        {/* key: a new unit starts the calculator afresh, so a weight typed in kg is never read as lb */}
        {tool === 'plates' && <PlateCalculator key={unit} unit={unit} />}
        {tool === 'max' && <OneRepMax key={unit} unit={unit} />}
        {tool === 'warmup' && <WarmUp key={unit} unit={unit} />}
        {tool === 'calories' && <Calories key={unit} unit={unit} />}
      </section>
      {!member && (
        <section className="card tools-cta">
          <h2 className="card-title">{t('tools.keepTrackOfItAll')}</h2>
          <p className="row-sub explain">{t('tools.repneticLogsEverySetSpots')}</p>
          <a className="pill-btn filled" href="/">
            {t('tools.tryRepneticFree')}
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
  const weightCheck = rangeCheck(weight, 0.5, 2000, t('tools.weightMustBe05', { unit }));
  const repsCheck = rangeCheck(reps, 1, 30, t('tools.repsMustBe1To'));
  const ok = weight && reps && !weightCheck.error && !repsCheck.error;
  // One rep is the max itself; the formula (the app's, for PRs) is meant for more than one
  const max = ok && (Number(reps) === 1 ? Number(weight) : e1rm(Number(weight), Number(reps)));
  return (
    <>
      <div className="form-grid">
        <Field
          id="max-weight"
          label={t('tools.weightLifted', { unit })}
          {...weightCheck}
          inputMode="decimal"
          value={inBox(weight)}
          onChange={decimal(setWeight)}
        />
        <Field
          id="max-reps"
          label={t('tools.reps')}
          {...repsCheck}
          inputMode="numeric"
          value={reps}
          onChange={digits(setReps)}
        />
      </div>
      <div className="estimate" role="status">
        {max ? (
          <>
            <p className="eyebrow">{t('tools.yourEstimatedOneRepMax')}</p>
            <p className="estimate-value">
              {half(max).toLocaleString(LOCALE)} <span>{unit}</span>
            </p>
            <dl className="tools-list">
              {[2, 3, 5, 8, 10, 12].map((n) => (
                <div key={n}>
                  <dt>{t('tools.reps2', { number: n })}</dt>
                  <dd>
                    {half(max / (1 + n / 30)).toLocaleString(LOCALE)} {unit}
                  </dd>
                </div>
              ))}
            </dl>
            <p className="row-sub explain">{t('tools.workedOutWithTheEpley')}</p>
          </>
        ) : (
          <p className="row-sub explain">{t('tools.typeAWeightYouLifted')}</p>
        )}
      </div>
    </>
  );
}

function WarmUp({ unit }) {
  const kit = KIT[unit];
  const [weight, setWeight] = useState('');
  const [bar, setBar] = useState(kit.bars[0]);
  const check = rangeCheck(weight, 1, 2000, t('tools.weightMustBe1To', { unit }));
  const sets = weight && !check.error ? warmups(Number(weight), bar, kit.plates) : null;
  return (
    <>
      <div className="form-grid">
        <Field
          id="warmup-weight"
          label={t('tools.workingWeight', { unit })}
          {...check}
          inputMode="decimal"
          value={inBox(weight)}
          onChange={decimal(setWeight)}
        />
        <BarSelect id="warmup-bar" unit={unit} value={bar} onChange={setBar} />
      </div>
      <div className="estimate" role="status">
        {sets?.length ? (
          <>
            <p className="eyebrow">{t('tools.yourWarmUpSets')}</p>
            <dl className="tools-list">
              {sets.map((s, i) => (
                <div key={i}>
                  <dt>{t('tools.set', { number: i + 1 })}</dt>
                  <dd>
                    {num(s.weight)} {unit} {TIMES} {s.reps}
                  </dd>
                </div>
              ))}
            </dl>
            <p className="row-sub explain">{t('tools.theEmptyBarThen40')}</p>
          </>
        ) : sets ? (
          <p className="row-sub explain">{t('tools.thatsTheBarAloneSo')}</p>
        ) : (
          <p className="row-sub explain">{t('tools.typeTheWeightOfYour')}</p>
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
  const today = dayKey(new Date()); // the phone's own day, as everywhere else
  const target =
    !bodyWeightCheck(weight, unit).error &&
    !heightCheck(height).error &&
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
        <GoalField value={goal} onChange={setGoal} />
        <WeightField id="cal-weight" unit={unit} value={weight} onChange={setWeight} />
        <HeightField id="cal-height" value={height} onChange={setHeight} />
        <BirthField age={0} value={birthDate} onChange={setBirthDate} />
        <SexField id="cal-sex" value={sex} onChange={setSex} />
        <ActivityField id="cal-activity" value={activity} onChange={setActivity} />
      </div>
      <div className="estimate" role="status">
        {target ? (
          <>
            <p className="eyebrow">{t('tools.yourDailyTarget')}</p>
            <p className="estimate-value">
              {target.kcal.toLocaleString(LOCALE)} <span>{t('tools.kcalADay')}</span>
            </p>
            <TargetNote target={target} />
            <dl className="tools-list">
              {[
                [t('tools.protein'), target.proteinG],
                [t('tools.carbs'), target.carbsG],
                [t('tools.fat'), target.fatG],
              ].map(([name, g]) => (
                <div key={name}>
                  <dt>{name}</dt>
                  <dd>{g} g</dd>
                </div>
              ))}
            </dl>
            <p className="row-sub explain">{t('tools.anEstimateTheMifflinSt')}</p>
          </>
        ) : (
          <p className="row-sub explain">{t('tools.fillInWeightHeightDate')}</p>
        )}
      </div>
    </>
  );
}
