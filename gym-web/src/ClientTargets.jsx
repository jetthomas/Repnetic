import { useState } from 'react';
import { getClientTargets, getClientWeights, saveClientTargets } from './api';
import { GoalField, KcalField, MacroFields } from './CalorieFields';
import ErrorMsg from './ErrorMsg';
import Notice from './Notice';
import { numberOrNull } from './numberInput';
import Skeleton from './Skeleton';
import targets, { kcalCheck, ownMacros } from './targets';
import { fromKg, weightUnit } from './units';
import useLoad from './useLoad';
import useSubmit from './useSubmit';
import useToday from './useToday';
import { atNoon, shortDate } from './week';
import { LOCALE, t } from './text';

// A client's goal and calorie target, for their PT to change. The API never sends the client's own
// answers (age, height, activity), so an estimate made from them can't show here
export default function ClientTargets({ token, id, ask, first }) {
  // Not kept: a form filled from an old answer could save over what the client changed since
  const { data, error } = useLoad(() => ask(getClientTargets(token, id)), [token, id, ask]);
  if (error && data === undefined) return <ErrorMsg>{error}</ErrorMsg>;
  if (data === undefined) return <Skeleton cards={1} lines={8} />;
  return <Form token={token} id={id} ask={ask} first={first} saved={data} />;
}

const text = (n) => String(n ?? '');

function Form({ token, id, ask, first, saved }) {
  const [form, setForm] = useState({
    goal: saved?.goal ?? 'maintain',
    kcalTarget: text(saved?.kcalTarget),
    proteinTargetG: text(saved?.proteinTargetG),
    carbsTargetG: text(saved?.carbsTargetG),
    fatTargetG: text(saved?.fatTargetG),
  });
  const [notice, setNotice] = useState('');
  const { loading, message, run } = useSubmit();
  const today = useToday();
  const { data: weights } = useLoad(
    () => ask(getClientWeights(token, id)),
    [token, id, ask],
    `client-${id}-weights`,
  );
  const latest = weights?.at(-1);
  const unit = weightUnit();

  const set = (field) => (value) => {
    setNotice('');
    setForm((f) => ({ ...f, [field]: value }));
  };
  const body = {
    goal: form.goal,
    kcalTarget: numberOrNull(form.kcalTarget),
    proteinTargetG: numberOrNull(form.proteinTargetG),
    carbsTargetG: numberOrNull(form.carbsTargetG),
    fatTargetG: numberOrNull(form.fatTargetG),
  };
  const macros = ownMacros(body);
  const target = targets(body);
  const badKcal = !!kcalCheck(form.kcalTarget).error; // its box says so

  function handleSubmit(event) {
    event.preventDefault();
    setNotice('');
    run(async () => {
      await ask(saveClientTargets(token, id, body));
      setNotice(t('clientTargets.savedSeesItOnCalories', { name: first }));
    });
  }

  return (
    <form className="card hero profile-form" onSubmit={handleSubmit}>
      <h2 className="section-title">{t('clientTargets.calorieTargets')}</h2>
      <p className="row-sub">{t('clientTargets.leaveCaloriesAndMacrosBlank', { name: first })}</p>
      <div className="form-grid">
        <GoalField value={form.goal} onChange={set('goal')} />
        <KcalField
          id="client-kcal"
          className="field span-2"
          label={t('clientTargets.dailyCalories')}
          value={form.kcalTarget}
          onChange={set('kcalTarget')}
        />
        <MacroFields
          legend={t('clientTargets.orSetMacros')}
          macros={[
            ['proteinTargetG', t('clientTargets.proteinG')],
            ['carbsTargetG', t('clientTargets.carbsG')],
            ['fatTargetG', t('clientTargets.fatG')],
          ].map(([field, label]) => [`client-${field}`, label, form[field], set(field)])}
        />
      </div>
      <div className="estimate" role="status">
        {macros.some ? (
          <p className="row-sub">{t('clientTargets.fillInProteinCarbsAnd')}</p>
        ) : macros.bad ? (
          <p className="field-error">{t('clientTargets.theMacrosMustComeTo')}</p>
        ) : target && (macros.all || !badKcal) ? (
          <>
            <p className="eyebrow">{t('clientTargets.sTarget', { name: first })}</p>
            <p className="estimate-value">
              {target.kcal.toLocaleString(LOCALE)} <span>{t('clientTargets.kcalADay')}</span>
            </p>
            <p className="row-sub">
              {macros.all
                ? t('clientTargets.fromTheMacros4Kcal')
                : t('clientTargets.yourNumberForThem')}
            </p>
          </>
        ) : (
          !badKcal && (
            <p className="row-sub">{t('clientTargets.sOwnEstimateIsUsed', { name: first })}</p>
          )
        )}
        {weights && (
          <p className="row-sub">
            {latest
              ? latest.date === today
                ? t('clientTargets.latestWeightToday', { weight: fromKg(latest.kg, unit), unit })
                : t('clientTargets.latestWeight', {
                    weight: fromKg(latest.kg, unit),
                    unit,
                    day: shortDate(atNoon(latest.date)),
                  })
              : t('clientTargets.noWeighInsYet')}
          </p>
        )}
      </div>
      <Notice>{notice}</Notice>
      <ErrorMsg>{message}</ErrorMsg>
      <button
        className="login-btn"
        type="submit"
        disabled={loading || macros.some || macros.bad || badKcal}
      >
        {loading ? t('clientTargets.saving') : t('clientTargets.save')}
      </button>
    </form>
  );
}
