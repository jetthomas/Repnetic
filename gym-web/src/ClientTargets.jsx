import { useState } from 'react';
import { getClientTargets, getClientWeights, saveClientTargets } from './api';
import ErrorMsg from './ErrorMsg';
import Field from './Field';
import Notice from './Notice';
import { digits, rangeCheck } from './numberInput';
import Skeleton from './Skeleton';
import targets, { GOALS } from './targets';
import { fromKg, weightUnit } from './units';
import useLoad from './useLoad';
import useSubmit from './useSubmit';
import useToday from './useToday';
import { atNoon, shortDate } from './week';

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
const number = (typed) => (typed === '' ? null : Number(typed));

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
    kcalTarget: number(form.kcalTarget),
    proteinTargetG: number(form.proteinTargetG),
    carbsTargetG: number(form.carbsTargetG),
    fatTargetG: number(form.fatTargetG),
  };
  const macros = [body.proteinTargetG, body.carbsTargetG, body.fatTargetG];
  const ownMacros = macros.every((g) => g !== null);
  // One or two of them: the API takes all three or none
  const someMacros = !ownMacros && macros.some((g) => g !== null);
  const target = targets(body);
  const outOfRange = (kcal) => kcal != null && !(kcal >= 800 && kcal <= 10_000);
  // All three, but making too few or too many calories for the API
  const macroKcal = ownMacros && outOfRange(target.kcal);
  const badKcal = outOfRange(body.kcalTarget); // its box says so

  function handleSubmit(event) {
    event.preventDefault();
    setNotice('');
    run(async () => {
      await ask(saveClientTargets(token, id, body));
      setNotice(`Saved. ${first} sees it on Calories.`);
    });
  }

  return (
    <form className="card hero profile-form" onSubmit={handleSubmit}>
      <h2 className="section-title">Calorie targets</h2>
      <p className="row-sub">
        Leave calories and macros blank to use the estimate from {first}’s own answers. Those
        answers stay private to {first}.
      </p>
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
                  checked={form.goal === value}
                  onChange={() => set('goal')(value)}
                />
                {label}
              </label>
            ))}
          </div>
        </fieldset>
        <Field
          id="client-kcal"
          className="field span-2"
          label="Daily calories"
          {...rangeCheck(form.kcalTarget, 800, 10_000, 'A calorie target must be 800 to 10,000.')}
          inputMode="numeric"
          value={form.kcalTarget}
          onChange={digits(set('kcalTarget'))}
        />
        <fieldset className="field span-2">
          <legend>Or set macros</legend>
          <div className="field-pair">
            {[
              ['proteinTargetG', 'Protein (g)'],
              ['carbsTargetG', 'Carbs (g)'],
              ['fatTargetG', 'Fat (g)'],
            ].map(([field, label]) => (
              <Field
                key={field}
                id={`client-${field}`}
                label={label}
                {...rangeCheck(form[field], 0, 1000, 'Must be 1,000 g or less.')}
                inputMode="numeric"
                value={form[field]}
                onChange={digits(set(field))}
              />
            ))}
          </div>
        </fieldset>
      </div>
      <div className="estimate" role="status">
        {someMacros ? (
          <p className="row-sub">Fill in protein, carbs and fat, or leave all three blank.</p>
        ) : macroKcal ? (
          <p className="field-error">The macros must come to 800 to 10,000 calories.</p>
        ) : target && (ownMacros || !badKcal) ? (
          <>
            <p className="eyebrow">{first}’s target</p>
            <p className="estimate-value">
              {target.kcal.toLocaleString()} <span>kcal a day.</span>
            </p>
            <p className="row-sub">
              {ownMacros
                ? 'From the macros: 4 kcal a gram of protein or carbs, 9 of fat.'
                : 'Your number for them.'}
            </p>
          </>
        ) : (
          !badKcal && <p className="row-sub">{first}’s own estimate is used.</p>
        )}
        {weights && (
          <p className="row-sub">
            {latest
              ? `Latest weight ${fromKg(latest.kg, unit)} ${unit}, ${latest.date === today ? 'today' : shortDate(atNoon(latest.date))}.`
              : 'No weigh-ins yet.'}
          </p>
        )}
      </div>
      <Notice>{notice}</Notice>
      <ErrorMsg>{message}</ErrorMsg>
      <button
        className="login-btn"
        type="submit"
        disabled={loading || someMacros || macroKcal || badKcal}
      >
        {loading ? 'Saving…' : 'Save'}
      </button>
    </form>
  );
}
