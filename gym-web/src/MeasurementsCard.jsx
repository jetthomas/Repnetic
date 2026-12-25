import { useEffect, useRef, useState } from 'react';
import { deleteMeasurement, getMeasurements, logMeasurement } from './api';
import DoneButton from './DoneButton';
import ErrorMsg from './ErrorMsg';
import Field from './Field';
import {
  PARTS,
  byPart,
  changeText,
  fromCm,
  lengthUnit,
  measurementCheck,
  toCm,
} from './measurements';
import { decimal, inBox } from './numberInput';
import pulse from './pulse';
import { weightUnit } from './units';
import useLoad from './useLoad';
import useSubmit from './useSubmit';
import { atNoon, shortDate } from './week';
import { lower, lowerFirst, num, t } from './text';

// A body part's measurement for `date`, and each part's latest with its change since the first
// `onDone` closes the pop-up it opens in, as on WeightCard
export default function MeasurementsCard({ token, date, isToday, onDone }) {
  const unit = lengthUnit(weightUnit());
  const [part, setPart] = useState(PARTS[0][0]);
  const [value, setValue] = useState('');
  const { loading, message, run } = useSubmit();
  // The day and part the box is for now: a failed save puts its number back only if they haven't changed
  const boxFor = useRef(`${date} ${part}`);
  useEffect(() => {
    boxFor.current = `${date} ${part}`;
  });
  // list: undefined = loading
  const {
    data: list,
    error,
    setData,
    reload,
  } = useLoad(() => getMeasurements(token), [token], 'measurements');

  const name = PARTS.find(([p]) => p === part)[1];
  const logged = list?.find((m) => m.date === date && m.part === part);
  const n = Number(value);
  const check = measurementCheck(value, unit);
  const valid = n > 0 && !check.error;

  // Logs and removes show at once. If the save fails the list goes back (and the number back in the box)
  function handleSubmit(event) {
    event.preventDefault();
    const typed = value;
    const cm = toCm(n, unit);
    const button = event.nativeEvent.submitter;
    run(async () => {
      const before = list;
      setData(
        [...list.filter((m) => m.date !== date || m.part !== part), { date, part, cm }].sort(
          (a, b) => a.date.localeCompare(b.date),
        ),
      );
      setValue('');
      try {
        await logMeasurement(token, date, part, cm);
      } catch (err) {
        setData(before);
        setValue((v) => (v === '' && boxFor.current === `${date} ${part}` ? typed : v));
        throw err;
      }
      if (button.name === 'done') onDone();
      else pulse(button);
      reload();
    });
  }

  const remove = (m) =>
    run(async () => {
      const before = list;
      setData(list.filter((x) => x !== m));
      try {
        await deleteMeasurement(token, m.date, m.part);
      } catch (err) {
        setData(before);
        throw err;
      }
      reload();
    });

  return (
    <section className="card" aria-labelledby="measurements-title">
      <h2 id="measurements-title" className="card-title">
        {t('measurementsCard.bodyMeasurements')}
      </h2>
      <div className="field">
        <label htmlFor="measure-part">{t('measurementsCard.bodyPart')}</label>
        <select
          id="measure-part"
          className="role-select"
          value={part}
          onChange={(e) => setPart(e.target.value)}
        >
          {PARTS.map(([p, label]) => (
            <option key={p} value={p}>
              {label}
            </option>
          ))}
        </select>
      </div>
      <form className="weigh-in" id="measurement-form" onSubmit={handleSubmit}>
        <Field
          id="measurement"
          label={
            isToday
              ? t('measurementsCard.partToday', { part: name, unit })
              : t('measurementsCard.partOn', { part: name, day: shortDate(atNoon(date)), unit })
          }
          {...check}
          inputMode="decimal"
          // The day's value, if there is one; typing a new one replaces it
          placeholder={logged ? num(fromCm(logged.cm, unit)) : ''}
          value={inBox(value)}
          onChange={decimal(setValue)}
        />
        {/* Named for the part: the Weight card above has a Log button too */}
        <button
          className="outline-btn"
          type="submit"
          aria-label={`${logged ? t('measurementsCard.update') : t('measurementsCard.log')} ${lower(name)}`}
          disabled={loading || !list || !valid}
        >
          {loading
            ? t('measurementsCard.saving')
            : logged
              ? t('measurementsCard.update')
              : t('measurementsCard.log')}
        </button>
      </form>
      <ErrorMsg>{message || error}</ErrorMsg>
      {list?.length > 0 && (
        <ul className="list">
          {byPart(list).map(({ part: p, name: label, first, last }) => (
            <li className="food-row" key={p}>
              <span className="row-text">
                <span>
                  {label}{' '}
                  <strong>
                    {num(fromCm(last.cm, unit))} {unit}
                  </strong>
                </span>
                <span className="row-sub">
                  {shortDate(atNoon(last.date))}
                  {first !== last &&
                    t('measurementsCard.since2', {
                      change: lowerFirst(changeText(first, last, unit)),
                      date: shortDate(atNoon(first.date)),
                    })}
                </span>
              </span>
              <button
                className="ghost-btn danger"
                type="button"
                aria-label={t('measurementsCard.removeOn', {
                  label: lower(label),
                  date: shortDate(atNoon(last.date)),
                })}
                onClick={() => remove(last)}
                disabled={loading}
              >
                {t('measurementsCard.remove')}
              </button>
            </li>
          ))}
        </ul>
      )}
      {list?.length === 0 && <p className="hint">{t('measurementsCard.logAMeasurementToSee')}</p>}
      {onDone && (
        <DoneButton
          form="measurement-form"
          typed={value !== ''}
          disabled={loading || (value !== '' && !list)}
          onDone={onDone}
        />
      )}
    </section>
  );
}
