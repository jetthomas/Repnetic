import { useEffect, useRef, useState } from 'react';
import { deleteWeight, getGoalWeight, getWeights, logWeight, putGoalWeight } from './api';
import ConfirmDialog from './ConfirmDialog';
import DoneButton from './DoneButton';
import ErrorMsg from './ErrorMsg';
import Field from './Field';
import GoalWeight from './GoalWeight';
import { decimal, inBox } from './numberInput';
import pulse from './pulse';
import { bodyWeightCheck, fromKg, toKg, weightUnit } from './units';
import useSubmit from './useSubmit';
import { atNoon, dayMonth, dayKey, shortDate } from './week';
import { everyText, weighInEvery, weighInStatus } from './weighIn';
import useLoad from './useLoad';
import { roundToTenth } from './utils';
import { lowerFirst, num, t } from './text';
import rich from './rich';

// A quick weigh-in for `date`, and the trend of the last 90 weigh-ins under it. `onDone` closes the
// pop-up it opens in (AccountScreen.jsx)
export default function WeightCard({ token, date, isToday, onDone }) {
  const unit = weightUnit();
  const [weight, setWeight] = useState('');
  const { loading, message, run } = useSubmit();
  const [removing, setRemoving] = useState(null); // the weigh-in awaiting a yes
  const [showAll, setShowAll] = useState(false);
  // The day the box is for now: a failed save puts its number back only if that hasn't changed
  const boxFor = useRef(date);
  useEffect(() => {
    boxFor.current = date;
  });

  // weights: undefined = loading
  const {
    data: weights,
    error,
    setData,
    reload,
  } = useLoad(() => getWeights(token), [token], 'weights');

  // { kg }, null for none; undefined while it loads, and with an API from before it
  const { data: goal, setData: setGoal } = useLoad(
    () => getGoalWeight(token),
    [token],
    'goal-weight',
  );

  const logged = weights?.find((w) => w.date === date);
  // Not blank or 0
  const valid = Number(weight) > 0;
  // Today only: whether a weigh-in is due, or when the next one is (how often is set in Account)
  const every = weighInEvery();
  const status =
    isToday && weights && weighInStatus(weights.at(-1)?.date, every, dayKey(new Date()));

  // Shown at once. If the save fails the list goes back, and the number back in the box
  function handleSubmit(event) {
    event.preventDefault();
    const typed = weight;
    const kg = toKg(Number(weight), unit);
    const button = event.nativeEvent.submitter;
    run(async () => {
      const before = weights;
      setData(
        [...(weights ?? []).filter((w) => w.date !== date), { date, kg }].sort((a, b) =>
          a.date.localeCompare(b.date),
        ),
      );
      setWeight('');
      try {
        await logWeight(token, date, kg);
      } catch (err) {
        setData(before);
        setWeight((w) => (w === '' && boxFor.current === date ? typed : w));
        throw err;
      }
      if (button.name === 'done') onDone();
      else pulse(button);
      reload();
    });
  }

  const text = (w) => `${num(fromKg(w.kg, unit))} ${unit}`;

  // Gone at once, and back if the API couldn't
  function remove() {
    const gone = removing;
    setRemoving(null);
    run(async () => {
      const before = weights;
      setData(weights.filter((w) => w !== gone));
      try {
        await deleteWeight(token, gone.date);
      } catch (err) {
        setData(before);
        throw err;
      }
      reload();
    });
  }

  const newest = [...(weights ?? [])].reverse();

  return (
    <section className="card" aria-labelledby="weight-title">
      <h2 id="weight-title" className="card-title">
        {t('weightCard.weight')}
      </h2>
      {status && (
        <p className="row-sub">
          {status.due
            ? t('weightCard.weighInDueToday', { often: lowerFirst(everyText(every)) })
            : t('weightCard.nextWeighIn', {
                date: shortDate(atNoon(status.next)),
                often: lowerFirst(everyText(every)),
              })}
        </p>
      )}
      <form className="weigh-in" id="weigh-in-form" onSubmit={handleSubmit}>
        <Field
          id="weigh-in"
          label={`${isToday ? t('weightCard.todaysWeight') : t('weightCard.weightOn', { date: shortDate(atNoon(date)) })} (${unit})`}
          {...bodyWeightCheck(weight, unit)}
          inputMode="decimal"
          // The day's weigh-in, if there is one; typing a new one replaces it
          placeholder={logged ? num(fromKg(logged.kg, unit)) : ''}
          value={inBox(weight)}
          onChange={decimal(setWeight)}
        />
        {/* Not till the weigh-ins load: a failed save puts the list back as it was before */}
        <button className="outline-btn" type="submit" disabled={loading || !weights || !valid}>
          {loading ? t('weightCard.saving') : logged ? t('weightCard.update') : t('weightCard.log')}
        </button>
      </form>
      <ErrorMsg>{message || error}</ErrorMsg>
      {goal && (
        <GoalWeight
          kg={goal.kg}
          latest={weights?.at(-1)?.kg}
          unit={unit}
          onSave={async (kg) => {
            await putGoalWeight(token, kg);
            setGoal({ kg });
          }}
        />
      )}
      {weights?.length >= 2 && <WeightChange weights={weights} unit={unit} goal={goal?.kg} />}
      {weights?.length < 2 && <p className="hint">{t('weightCard.logYourWeightOnTwo')}</p>}
      {newest.length > 0 && (
        <>
          <h3 className="weigh-ins-title">{t('weightCard.weighIns')}</h3>
          <ul className="list" id="weigh-ins">
            {newest.slice(0, showAll ? undefined : 3).map((w) => (
              <li className="food-row" key={w.date}>
                <span className="row-text">
                  <strong>{text(w)}</strong>
                  <span className="row-sub">{shortDate(atNoon(w.date))}</span>
                </span>
                <button
                  className="ghost-btn danger"
                  type="button"
                  aria-label={t('weightCard.removeOn', {
                    text: text(w),
                    date: shortDate(atNoon(w.date)),
                  })}
                  onClick={() => setRemoving(w)}
                  disabled={loading}
                >
                  {t('weightCard.remove')}
                </button>
              </li>
            ))}
          </ul>
          {newest.length > 3 && (
            <button
              className="outline-btn"
              type="button"
              aria-expanded={showAll}
              aria-controls="weigh-ins"
              onClick={() => setShowAll(!showAll)}
            >
              {showAll ? t('weightCard.showFewer') : t('weightCard.showAllWeighIns')}
            </button>
          )}
        </>
      )}
      {onDone && (
        <DoneButton
          form="weigh-in-form"
          typed={weight !== ''}
          disabled={loading || (weight !== '' && !weights)}
          onDone={onDone}
        />
      )}
      {removing && (
        <ConfirmDialog
          title={t('weightCard.remove2', { text: text(removing) })}
          body={t('weightCard.yourWeighInOnGoes', { date: shortDate(atNoon(removing.date)) })}
          confirmLabel={t('weightCard.remove')}
          danger
          onConfirm={remove}
          onCancel={() => setRemoving(null)}
        />
      )}
    </section>
  );
}

// How far two or more weigh-ins moved, over their chart. A PT sees a client's too (ClientOverview.jsx)
export function WeightChange({ weights, unit, goal }) {
  const change = roundToTenth(fromKg(weights.at(-1).kg - weights[0].kg, unit));
  const since = dayMonth(atNoon(weights[0].date));
  return (
    <>
      <p className="row-sub">
        {change === 0
          ? t('weightCard.noChangeSince', { since })
          : t(change < 0 ? 'weightCard.downSince' : 'weightCard.upSince', {
              by: Math.abs(change),
              unit,
              since,
            })}
      </p>
      <WeightTrend weights={weights} unit={unit} goal={goal} />
    </>
  );
}

// shortcut: hand-drawn SVG line, like BarChart's CSS bars; use a chart library if it needs zoom or ranges
// The weigh-ins over time, oldest at the left and spaced by date. Pointing at it (or dragging a
// finger across it) reads out the nearest weigh-in; otherwise the readout is the latest. `goal` (kg) is
// a dashed line, and the plot reaches it however far off it is
function WeightTrend({ weights, unit, goal }) {
  const [pointedAt, setAt] = useState(null); // index of the weigh-in pointed at; null = none
  // A failed save can take a weigh-in back off the list while the last one is pointed at
  const at = pointedAt !== null && pointedAt < weights.length ? pointedAt : null;
  const time = (w) => new Date(atNoon(w.date)).getTime();
  const start = time(weights[0]);
  const span = time(weights.at(-1)) - start; // > 0: two weigh-ins are on two different days
  const values = weights.map((w) => fromKg(w.kg, unit));
  const target = goal ? [fromKg(goal, unit)] : [];
  const low = Math.min(...values, ...target);
  const high = Math.max(...values, ...target);
  // At least 1 kg (or lb) top to bottom, so a day's water weight doesn't look like a cliff
  const pad = Math.max(0, 1 - (high - low)) / 2;
  const lo = Math.floor(low - pad);
  const hi = Math.ceil(high + pad);
  // 0 to 100 on both axes; y = 0 is the top
  const points = weights.map((w, i) => ({
    x: ((time(w) - start) / span) * 100,
    y: ((hi - values[i]) / (hi - lo)) * 100,
  }));
  const shown = at ?? points.length - 1;

  function point(event) {
    const box = event.currentTarget.getBoundingClientRect();
    const x = ((event.clientX - box.left) / box.width) * 100;
    let nearest = 0;
    points.forEach((p, i) => {
      if (Math.abs(p.x - x) < Math.abs(points[nearest].x - x)) nearest = i;
    });
    setAt(nearest);
  }

  return (
    <figure className="weight-trend">
      <p className="trend-readout" aria-hidden="true">
        {rich('weightCard.on', [<strong />], {
          weight: values[shown],
          unit,
          date: shortDate(atNoon(weights[shown].date)),
        })}
      </p>
      <div
        className="trend-plot"
        aria-hidden="true"
        onPointerDown={point}
        onPointerMove={point}
        onPointerLeave={() => setAt(null)}
      >
        <span className="trend-label top">{hi}</span>
        <span className="trend-label bottom">{lo}</span>
        {target.map((at) => (
          // Its word goes under the line near the top, where it would print over the readout
          <span
            className={(hi - at) / (hi - lo) < 0.2 ? 'trend-goal under' : 'trend-goal'}
            key="goal"
            style={{ top: `${((hi - at) / (hi - lo)) * 100}%` }}
          >
            <span>{t('weightCard.goal')}</span>
          </span>
        ))}
        <svg viewBox="0 0 100 100" preserveAspectRatio="none">
          {at !== null && (
            <line className="trend-cursor" x1={points[at].x} x2={points[at].x} y1="0" y2="100" />
          )}
          <path
            className="trend-line"
            d={points.map((p, i) => `${i ? 'L' : 'M'}${p.x} ${p.y}`).join(' ')}
          />
        </svg>
        {/* HTML, not SVG: the plot stretches to fit, which would squash a circle */}
        <span
          className="trend-dot"
          style={{ left: `${points[shown].x}%`, top: `${points[shown].y}%` }}
        />
      </div>
      <div className="bar-axis" aria-hidden="true">
        <span>{shortDate(atNoon(weights[0].date))}</span>
        <span>{shortDate(atNoon(weights.at(-1).date))}</span>
      </div>
      {/* The line is a picture; a screen reader gets the exact numbers from this table */}
      <div className="visually-hidden">
        <table>
          <caption>{t('weightCard.weight2', { unit })}</caption>
          <thead>
            <tr>
              <th scope="col">{t('weightCard.day')}</th>
              <th scope="col">{t('weightCard.weight')}</th>
            </tr>
          </thead>
          <tbody>
            {weights.map((w, i) => (
              <tr key={w.date}>
                <td>{shortDate(atNoon(w.date))}</td>
                <td>{values[i]}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </figure>
  );
}
