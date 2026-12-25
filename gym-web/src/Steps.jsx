import { useEffect, useRef } from 'react';
import { HeightField, SexField, WeightField } from './CalorieFields';
import { weightUnit } from './units';
import { LOCALE, t } from './text';

// The parts of a form in steps (useSteps.js): the calorie set-up and a new member's first day

// How far along it is
export function StepBar({ step, of }) {
  return (
    <>
      <div className="step-bar" aria-hidden="true">
        {Array.from({ length: of }, (_, i) => (
          <i key={i} className={i < step ? 'at' : undefined} />
        ))}
      </div>
      <p className="row-sub step-count">{t('steps.stepOf', { step, of })}</p>
    </>
  );
}

// A step's title, which takes focus as its step opens: the button that was tapped has gone, and a
// screen reader starts from here. Give it a key of its own for each step. `tag`: h1 or h2
export function StepTitle({ tag: Tag, focus, ...rest }) {
  const ref = useRef(null);
  useEffect(() => {
    if (focus) ref.current.focus({ preventScroll: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- as it opens only
  }, []);
  return <Tag ref={ref} tabIndex={-1} {...rest} />;
}

// One choice out of a few, each a big row: options are [id, title, line under it]
export function Picks({ name, labelledBy, options, value, onPick }) {
  return (
    <fieldset className="picks" aria-labelledby={labelledBy}>
      {options.map(([id, title, sub]) => (
        <label className="pick" key={id}>
          <input
            type="radio"
            name={name}
            value={id}
            checked={value === id}
            onChange={() => onPick(id)}
          />
          <span>
            <strong>{title}</strong>
            {sub && <span className="row-sub">{sub}</span>}
          </span>
        </label>
      ))}
    </fieldset>
  );
}

// Weight, height and sex, as typed; `children` go between. aboutDone (units.js)
// says when they'll do
export function AboutFields({ about, onChange, children }) {
  const set = (field) => (value) => onChange({ ...about, [field]: value });
  return (
    <>
      <div className="field-pair">
        <WeightField
          id="about-weight"
          unit={weightUnit()}
          value={about.weight}
          onChange={set('weight')}
        />
        <HeightField id="about-height" value={about.height} onChange={set('height')} />
      </div>
      {children}
      <SexField
        id="about-sex"
        note={t('steps.onlyUsedInTheCalorie')}
        value={about.sex}
        onChange={set('sex')}
      />
    </>
  );
}

// A calorie target (targets.js) in big: the calories, then the macros
export function TargetNumbers({ target }) {
  return (
    <>
      <p className="big-kcal">
        {target.kcal.toLocaleString(LOCALE)} <small>{t('steps.kcalADay')}</small>
      </p>
      <dl className="macro-three">
        {[
          [t('steps.protein'), target.proteinG],
          [t('steps.carbs'), target.carbsG],
          [t('steps.fat'), target.fatG],
        ].map(([label, g]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{g} g</dd>
          </div>
        ))}
      </dl>
    </>
  );
}

// Back, except on the first step, and the button that goes on
export function StepFoot({ onBack, disabled, children }) {
  return (
    <div className="step-foot">
      {onBack && (
        <button className="outline-btn" type="button" onClick={onBack}>
          {t('steps.back')}
        </button>
      )}
      <button className="pill-btn filled" type="submit" disabled={disabled}>
        {children}
      </button>
    </div>
  );
}
