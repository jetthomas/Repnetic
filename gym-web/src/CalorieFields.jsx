import { useState } from 'react';
import birthDateCheck from './birthDate';
import BirthDateField from './BirthDateField';
import Field from './Field';
import { decimal, digits, inBox } from './numberInput';
import Segmented from './Segmented';
import { ACTIVITIES, GOALS, gramsCheck, kcalCheck } from './targets';
import { bodyWeightCheck, heightCheck } from './units';
import { t } from './text';

// The boxes the calorie forms share: the member's own (ProfileForm), their PT's (ClientTargets), the
// set-up steps (Steps.jsx) and the free calculator (Tools)

export const GoalField = ({ value, onChange }) => (
  <Segmented
    legend={t('calorieFields.goal')}
    name="goal"
    options={GOALS}
    value={value}
    onChange={onChange}
    className="field span-2"
  />
);

export function WeightField({ id, unit, value, onChange }) {
  return (
    <Field
      id={id}
      label={t('calorieFields.weight', { unit })}
      {...bodyWeightCheck(value, unit)}
      inputMode="decimal"
      value={inBox(value)}
      onChange={decimal(onChange)}
    />
  );
}

export function HeightField({ id, value, onChange }) {
  return (
    <Field
      id={id}
      label={t('calorieFields.heightCm')}
      {...heightCheck(value)}
      inputMode="decimal"
      value={inBox(value)}
      onChange={decimal(onChange)}
    />
  );
}

// Sign-up's three boxes, holding YYYY-MM-DD: '' until they make a real date. Left blank is fine here.
// `age`: the youngest it takes. `hint`: a line under them
export function BirthField({ age, hint = null, value, onChange }) {
  const [typed, setTyped] = useState(() => {
    const [year = '', month = '', day = ''] = value ? value.split('-') : [];
    return { day, month, year };
  });
  const blank = !typed.day && !typed.month && !typed.year;
  return (
    <BirthDateField
      value={typed}
      check={blank ? { error: '' } : birthDateCheck(typed, age)}
      hint={hint}
      onChange={(next) => {
        setTyped(next);
        onChange(birthDateCheck(next, age).date ?? '');
      }}
    />
  );
}

// `note`: a line under the box
export function SexField({ id, note, value, onChange }) {
  return (
    <div className="field">
      <label htmlFor={id}>{t('calorieFields.sex')}</label>
      <select
        id={id}
        className="role-select"
        aria-describedby={note && `${id}-note`}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      >
        <option value="">{t('calorieFields.preferNotToSay')}</option>
        <option value="female">{t('calorieFields.female')}</option>
        <option value="male">{t('calorieFields.male')}</option>
      </select>
      {note && (
        <p className="row-sub" id={`${id}-note`}>
          {note}
        </p>
      )}
    </div>
  );
}

export function ActivityField({ id, value, onChange }) {
  return (
    <div className="field span-2">
      <label htmlFor={id}>{t('calorieFields.activityLevel')}</label>
      <select
        id={id}
        className="role-select"
        value={value}
        onChange={(e) => onChange(e.target.value)}
      >
        <option value="">{t('calorieFields.choose')}</option>
        {ACTIVITIES.map((label, i) => (
          <option key={label} value={i + 1}>
            {label}
          </option>
        ))}
      </select>
    </div>
  );
}

export function KcalField({ id, label, className, value, onChange }) {
  return (
    <Field
      id={id}
      className={className}
      label={label}
      {...kcalCheck(value)}
      inputMode="numeric"
      value={value}
      onChange={digits(onChange)}
    />
  );
}

// macros: [id, label, value, set] for each of the three
export function MacroFields({ legend, macros }) {
  return (
    <fieldset className="field span-2">
      <legend>{legend}</legend>
      <div className="field-pair">
        {macros.map(([id, label, value, set]) => (
          <Field
            key={id}
            id={id}
            label={label}
            {...gramsCheck(value)}
            inputMode="numeric"
            value={value}
            onChange={digits(set)}
          />
        ))}
      </div>
    </fieldset>
  );
}
