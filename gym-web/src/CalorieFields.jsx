import Field from './Field';
import { decimal, digits } from './numberInput';
import Segmented from './Segmented';
import { ACTIVITIES, GOALS, gramsCheck, kcalCheck } from './targets';
import { bodyWeightCheck, heightCheck } from './units';

// The boxes the calorie forms share: the member's own (ProfileForm), their PT's (ClientTargets), the
// set-up steps (Steps.jsx) and the free calculator (Tools)

export const GoalField = ({ value, onChange }) => (
  <Segmented
    legend="Goal"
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
      label={`Weight (${unit})`}
      {...bodyWeightCheck(value, unit)}
      inputMode="decimal"
      value={value}
      onChange={decimal(onChange)}
    />
  );
}

export function HeightField({ id, value, onChange }) {
  return (
    <Field
      id={id}
      label="Height (cm)"
      {...heightCheck(value)}
      inputMode="decimal"
      value={value}
      onChange={decimal(onChange)}
    />
  );
}

// `children`: a line under the box
export function BirthField({ id, today, value, onChange, children }) {
  return (
    <div className="field">
      <label htmlFor={id}>Date of birth</label>
      <input
        id={id}
        type="date"
        max={today}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
      {children}
    </div>
  );
}

// `note`: a line under the box
export function SexField({ id, note, value, onChange }) {
  return (
    <div className="field">
      <label htmlFor={id}>Sex</label>
      <select
        id={id}
        className="role-select"
        aria-describedby={note && `${id}-note`}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      >
        <option value="">Prefer not to say</option>
        <option value="female">Female</option>
        <option value="male">Male</option>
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
      <label htmlFor={id}>Activity level</label>
      <select
        id={id}
        className="role-select"
        value={value}
        onChange={(e) => onChange(e.target.value)}
      >
        <option value="">Choose…</option>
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
