import { useState } from 'react';
import ErrorMsg from './ErrorMsg';
import Field from './Field';
import { decimal } from './numberInput';
import { bodyWeightCheck, fromKg, toKg } from './units';
import useSubmit from './useSubmit';
import { roundToTenth } from './utils';

// The weight the member is aiming for, on the Weight card: a button until one is set, then how far
// `latest` (their newest weigh-in, if any) is from it. onSave(kg), or null to take it off
export default function GoalWeight({ kg, latest, unit, onSave }) {
  const [typed, setTyped] = useState(null); // what's in the box; null = not editing
  const { loading, message, setMessage, run } = useSubmit();
  const save = (next) =>
    run(async () => {
      await onSave(next);
      setTyped(null);
    });
  const open = () => {
    setMessage('');
    setTyped(kg ? String(fromKg(kg, unit)) : '');
  };

  if (typed !== null) {
    const check = bodyWeightCheck(typed, unit);
    return (
      <form
        className="goal-edit"
        onSubmit={(e) => {
          e.preventDefault();
          save(toKg(Number(typed), unit));
        }}
      >
        <div className="weigh-in">
          <Field
            id="goal-weight"
            label={`Goal weight (${unit})`}
            {...check}
            inputMode="decimal"
            autoFocus
            value={typed}
            onChange={decimal(setTyped)}
          />
          <button
            className="outline-btn"
            type="submit"
            aria-label="Save goal weight"
            disabled={loading || !typed || !!check.error}
          >
            {loading ? 'Saving…' : 'Save'}
          </button>
        </div>
        <ErrorMsg>{message}</ErrorMsg>
        <div className="goal-more">
          <button className="link-btn" type="button" onClick={() => setTyped(null)}>
            Cancel
          </button>
          {kg && (
            <button
              className="link-btn danger"
              type="button"
              disabled={loading}
              onClick={() => save(null)}
            >
              Remove goal
            </button>
          )}
        </div>
      </form>
    );
  }
  if (!kg)
    return (
      <button className="outline-btn goal-set" type="button" onClick={open}>
        Set a goal weight
      </button>
    );
  const left = latest && roundToTenth(fromKg(latest, unit) - fromKg(kg, unit));
  return (
    <div className="goal-row">
      <p className="row-text">
        <strong>
          Goal weight {fromKg(kg, unit)} {unit}
        </strong>
        {latest && (
          <span className="row-sub">
            {left === 0
              ? 'You’re there'
              : `${Math.abs(left)} ${unit} to ${left > 0 ? 'lose' : 'gain'}`}
          </span>
        )}
      </p>
      <button className="outline-btn" type="button" aria-label="Change goal weight" onClick={open}>
        Change
      </button>
    </div>
  );
}
