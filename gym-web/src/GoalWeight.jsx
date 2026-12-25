import { useState } from 'react';
import ErrorMsg from './ErrorMsg';
import Field from './Field';
import { decimal, inBox } from './numberInput';
import { bodyWeightCheck, fromKg, toKg } from './units';
import useSubmit from './useSubmit';
import { roundToTenth } from './utils';
import { t } from './text';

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
            label={t('goalWeight.goalWeight', { unit })}
            {...check}
            inputMode="decimal"
            autoFocus
            value={inBox(typed)}
            onChange={decimal(setTyped)}
          />
          <button
            className="outline-btn"
            type="submit"
            aria-label={t('goalWeight.saveGoalWeight')}
            disabled={loading || !typed || !!check.error}
          >
            {loading ? t('goalWeight.saving') : t('goalWeight.save')}
          </button>
        </div>
        <ErrorMsg>{message}</ErrorMsg>
        <div className="goal-more">
          <button className="link-btn" type="button" onClick={() => setTyped(null)}>
            {t('goalWeight.cancel')}
          </button>
          {kg && (
            <button
              className="link-btn danger"
              type="button"
              disabled={loading}
              onClick={() => save(null)}
            >
              {t('goalWeight.removeGoal')}
            </button>
          )}
        </div>
      </form>
    );
  }
  if (!kg)
    return (
      <button className="outline-btn goal-set" type="button" onClick={open}>
        {t('goalWeight.setAGoalWeight')}
      </button>
    );
  const left = latest && roundToTenth(fromKg(latest, unit) - fromKg(kg, unit));
  return (
    <div className="goal-row">
      <p className="row-text">
        <strong>{t('goalWeight.goalWeight2', { weight: fromKg(kg, unit), unit })}</strong>
        {latest && (
          <span className="row-sub">
            {left === 0
              ? t('goalWeight.youreThere')
              : t(left > 0 ? 'goalWeight.toLose' : 'goalWeight.toGain', {
                  amount: Math.abs(left),
                  unit,
                })}
          </span>
        )}
      </p>
      <button
        className="outline-btn"
        type="button"
        aria-label={t('goalWeight.changeGoalWeight')}
        onClick={open}
      >
        {t('goalWeight.change')}
      </button>
    </div>
  );
}
