import { useEffect, useRef, useState } from 'react';
import { getWeights, logWeight } from './api';
import ErrorMsg from './ErrorMsg';
import Field from './Field';
import { decimal } from './numberInput';
import pulse from './pulse';
import { bodyWeightCheck, fromKg, toKg, weightUnit } from './units';
import useSubmit from './useSubmit';
import { dateText, dayKey, shortDate } from './week';
import { everyText, weighInEvery, weighInStatus } from './weighIn';
import useLoad from './useLoad';

const noon = (day) => `${day}T12:00:00`;
// To 0.1, for the trend text: "Down 1.2 kg"
const tenth = (n) => Math.round(n * 10) / 10;

// A quick weigh-in for `date`, and the trend of the last 90 weigh-ins under it. `children` go at the
// bottom: the Done of the pop-up it opens in (AccountScreen.jsx)
export default function WeightCard({ token, date, isToday, children }) {
  const unit = weightUnit();
  const [weight, setWeight] = useState('');
  const { loading, message, run } = useSubmit();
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
      pulse(button);
      reload();
    });
  }

  let trend = null;
  if (weights?.length >= 2) {
    const change = tenth(fromKg(weights.at(-1).kg - weights[0].kg, unit));
    const since = dateText(noon(weights[0].date), { day: 'numeric', month: 'short' });
    trend =
      change === 0
        ? `No change since ${since}`
        : `${change < 0 ? 'Down' : 'Up'} ${Math.abs(change)} ${unit} since ${since}`;
  }

  return (
    <section className="card" aria-labelledby="weight-title">
      <h2 id="weight-title" className="card-title">
        Weight
      </h2>
      {status && (
        <p className="row-sub">
          {status.due ? 'Weigh-in due today' : `Next weigh-in ${shortDate(noon(status.next))}`},{' '}
          {everyText(every).toLowerCase()}
        </p>
      )}
      <form className="weigh-in" onSubmit={handleSubmit}>
        <Field
          id="weigh-in"
          label={`${isToday ? "Today's weight" : `Weight on ${shortDate(noon(date))}`} (${unit})`}
          {...bodyWeightCheck(weight, unit)}
          inputMode="decimal"
          // The day's weigh-in, if there is one; typing a new one replaces it
          placeholder={logged ? String(fromKg(logged.kg, unit)) : ''}
          value={weight}
          onChange={decimal(setWeight)}
        />
        {/* Not till the weigh-ins load: a failed save puts the list back as it was before */}
        <button className="outline-btn" type="submit" disabled={loading || !weights || !valid}>
          {loading ? 'Saving…' : logged ? 'Update' : 'Log'}
        </button>
      </form>
      <ErrorMsg>{message || error}</ErrorMsg>
      {trend && (
        <>
          <p className="row-sub">{trend}</p>
          <WeightTrend weights={weights} unit={unit} />
        </>
      )}
      {weights?.length < 2 && (
        <p className="hint">Log your weight on two different days to see your trend.</p>
      )}
      {children}
    </section>
  );
}

// shortcut: hand-drawn SVG line, like BarChart's CSS bars; use a chart library if it needs zoom or ranges
// The weigh-ins over time, oldest at the left and spaced by date. Pointing at it (or dragging a
// finger across it) reads out the nearest weigh-in; otherwise the readout is the latest
function WeightTrend({ weights, unit }) {
  const [pointedAt, setAt] = useState(null); // index of the weigh-in pointed at; null = none
  // A failed save can take a weigh-in back off the list while the last one is pointed at
  const at = pointedAt !== null && pointedAt < weights.length ? pointedAt : null;
  const time = (w) => new Date(noon(w.date)).getTime();
  const start = time(weights[0]);
  const span = time(weights.at(-1)) - start; // > 0: two weigh-ins are on two different days
  const values = weights.map((w) => fromKg(w.kg, unit));
  const low = Math.min(...values);
  const high = Math.max(...values);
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
        <strong>
          {values[shown]} {unit}
        </strong>{' '}
        on {shortDate(noon(weights[shown].date))}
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
        <span>{shortDate(noon(weights[0].date))}</span>
        <span>{shortDate(noon(weights.at(-1).date))}</span>
      </div>
      {/* The line is a picture; a screen reader gets the exact numbers from this table */}
      <div className="visually-hidden">
        <table>
          <caption>Weight ({unit})</caption>
          <thead>
            <tr>
              <th scope="col">Day</th>
              <th scope="col">Weight</th>
            </tr>
          </thead>
          <tbody>
            {weights.map((w, i) => (
              <tr key={w.date}>
                <td>{shortDate(noon(w.date))}</td>
                <td>{values[i]}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </figure>
  );
}
