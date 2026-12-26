import { useRef, useState } from 'react';
import { addWater, getWater } from './api';
import { Meter } from './CaloriesScreen';
import ErrorMsg from './ErrorMsg';
import Field from './Field';
import { digits, rangeCheck } from './numberInput';
import Odometer from './Odometer';
import pulse from './pulse';
import { weightUnit } from './units';
import useLoad from './useLoad';
import { amounts, fromMl, toMl, waterGoal, waterText, waterUnit } from './water';
import { LOCALE, MINUS, PLUS, t } from './text';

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
  const [other, setOther] = useState(false); // the box for another amount is open
  const [message, setMessage] = useState('');
  // Saves wait their turn, so the totals reach the server in the order tapped. A day's `round` goes
  // up when one of its saves fails: that day's taps queued behind it are dropped with it, other days' not
  const queue = useRef({ last: Promise.resolve(), round: {} });
  // Loads again whenever `date` changes, like useEffect with [token, date]
  const { data, error, setData } = useLoad(
    () => getWater(token, date),
    [token, date],
    `water-${date}`,
  );
  // Another day's total isn't shown while this day's is loading
  const ml = data?.date === date ? data.ml : null;
  const most = fromMl(MOST, unit);
  const customValid = Number(custom) >= 1 && Number(custom) <= most;

  // Shown at once, and the change (not the new total, which would undo what another device added) saved
  // behind it. If a save fails, the total goes back to `before`: what it was before that tap, as the
  // taps before it were saved in order and the ones after it are dropped. `button` pulses once its save
  // goes through; not if it fails, or is dropped behind one that did
  function change(by, button) {
    const before = ml;
    const total = Math.max(0, ml + by);
    const q = queue.current;
    const round = q.round[date] ?? 0;
    setData({ date, ml: total });
    if (by > 0) setLast(by);
    setMessage('');
    const mine = q.last.then(async () => {
      if (round !== (q.round[date] ?? 0)) return;
      try {
        const saved = await addWater(token, date, by);
        pulse(button);
        // The server's total, once no tap is waiting that it doesn't count yet
        if (q.last === mine) setData((d) => (d?.date === date ? saved : d));
      } catch (err) {
        q.round[date] = round + 1;
        setData((d) => (d?.date === date ? { date, ml: before } : d));
        setMessage(err.message);
      }
    });
    q.last = mine;
  }

  function addCustom(event) {
    event.preventDefault();
    change(toMl(Number(custom), unit), event.nativeEvent.submitter);
    setCustom('');
  }

  return (
    <section className="water" aria-labelledby="water-title">
      <h2 id="water-title" className="meal-title">
        {t('waterCard.water')}
      </h2>
      <p className="row-sub">
        <Odometer text={ml == null ? '–' : fromMl(ml, unit).toLocaleString(LOCALE)} />{' '}
        {t('waterCard.of', { amount: waterText(goal, unit) })}
      </p>
      <Meter value={ml ?? 0} max={goal} />
      <div className="water-buttons">
        {[glass, bottle].map((a) => (
          <button
            key={a}
            type="button"
            className="outline-btn"
            disabled={ml == null}
            onClick={(e) => change(a, e.currentTarget)}
          >
            {PLUS}
            {waterText(a, unit)}
          </button>
        ))}
        <button
          type="button"
          className="outline-btn"
          aria-label={t('waterCard.takeOff', { amount: waterText(last, unit) })}
          disabled={!ml}
          onClick={() => change(-last)}
        >
          {MINUS}
          {waterText(last, unit)}
        </button>
      </div>
      {!other && (
        <button className="link-btn" type="button" onClick={() => setOther(true)}>
          {t('waterCard.addAnotherAmount')}
        </button>
      )}
      {other && (
        <form className="water-custom" onSubmit={addCustom}>
          <Field
            id="water-custom"
            label={t('waterCard.otherAmount', { unit })}
            {...rangeCheck(
              custom,
              1,
              most,
              t('waterCard.mustBe1To', { amount: waterText(MOST, unit) }),
            )}
            autoFocus
            inputMode="numeric"
            value={custom}
            onChange={digits(setCustom)}
          />
          <button className="outline-btn" type="submit" disabled={ml == null || !customValid}>
            {t('waterCard.add')}
          </button>
        </form>
      )}
      <ErrorMsg>{message || error}</ErrorMsg>
    </section>
  );
}
