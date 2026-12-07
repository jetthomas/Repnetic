import { useState } from 'react';
import { getWater, setWater } from './api';
import { Meter } from './CaloriesScreen';
import ErrorMsg from './ErrorMsg';
import Field from './Field';
import { digits, rangeCheck } from './numberInput';
import Odometer from './Odometer';
import { weightUnit } from './units';
import useLoad from './useLoad';
import useSubmit from './useSubmit';
import { amounts, fromMl, toMl, waterGoal, waterText, waterUnit } from './water';

// The most the typed box adds at once, in ml: a big bottle
const MOST = 2000;

// The day's water against the goal set in Account: a glass, a bottle or a typed amount to add, and
// − to take the last one added back off
export default function WaterCard({ token, date }) {
  const unit = waterUnit(weightUnit());
  const goal = waterGoal();
  const [glass, bottle] = amounts(unit);
  // The last amount added, in ml, which − takes off. Forgotten on leaving the screen: one glass till then
  const [last, setLast] = useState(glass);
  const [custom, setCustom] = useState('');
  const { loading, message, run } = useSubmit();
  // Loads again whenever `date` changes, like useEffect with [token, date]
  const { data, error, setData } = useLoad(() => getWater(token, date), [token, date]);
  // Another day's total isn't shown while this day's is loading
  const ml = data?.date === date ? data.ml : null;
  const most = fromMl(MOST, unit);
  const customValid = Number(custom) >= 1 && Number(custom) <= most;

  // Sends the new total, not the change. The buttons stay disabled until it's saved and shown, so
  // the next tap adds to it rather than to the old total. `then` runs only once it's saved
  const change = (by, then) =>
    run(async () => {
      const total = Math.max(0, ml + by);
      await setWater(token, date, total);
      setData({ date, ml: total });
      if (by > 0) setLast(by);
      then?.();
    });

  function addCustom(event) {
    event.preventDefault();
    change(toMl(Number(custom), unit), () => setCustom(''));
  }

  return (
    <section className="card" aria-labelledby="water-title">
      <h2 id="water-title" className="card-title">
        Water
      </h2>
      <p className="row-sub">
        <Odometer text={fromMl(ml ?? 0, unit).toLocaleString()} /> of {waterText(goal, unit)}
      </p>
      <Meter value={ml ?? 0} max={goal} />
      <div className="water-buttons">
        {[glass, bottle].map((a) => (
          <button
            key={a}
            type="button"
            className="outline-btn"
            disabled={loading || ml == null}
            onClick={() => change(a)}
          >
            +{waterText(a, unit)}
          </button>
        ))}
        <button
          type="button"
          className="outline-btn"
          aria-label={`Take off ${waterText(last, unit)}`}
          disabled={loading || !ml}
          onClick={() => change(-last)}
        >
          −{waterText(last, unit)}
        </button>
      </div>
      <form className="water-custom" onSubmit={addCustom}>
        <Field
          id="water-custom"
          label={`Other amount (${unit})`}
          {...rangeCheck(custom, 1, most, `Must be 1 to ${waterText(MOST, unit)}.`)}
          inputMode="numeric"
          value={custom}
          onChange={digits(setCustom)}
        />
        <button
          className="outline-btn"
          type="submit"
          disabled={loading || ml == null || !customValid}
        >
          Add
        </button>
      </form>
      <ErrorMsg>{message || error}</ErrorMsg>
    </section>
  );
}
