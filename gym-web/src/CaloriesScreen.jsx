import { forwardRef, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { addFoods, deleteFood, getFood, getHealth, saveMeal } from './api';
import ErrorMsg from './ErrorMsg';
import { exportCardImage } from './ExportImage';
import FoodSheet from './FoodSheet';
import { ChevronLeft, ChevronRight, Sliders } from './icons';
import logo from './logo.svg';
import Odometer from './Odometer';
import ProfileForm from './ProfileForm';
import targets from './targets';
import { MACROS, MEALS, mealName, total } from './meals';
import useSubmit from './useSubmit';
import SwapsCard from './SwapsCard';
import WaterCard from './WaterCard';
import WeightCard from './WeightCard';
import { addDays, dateText, dayKey } from './week';
import useLoad from './useLoad';

const today = () => dayKey(new Date());
// P 50g · C 100g · F 20g, summed over one food or a whole meal
const macros = (foods) =>
  [
    ['P', 'proteinG', 'macro-protein'],
    ['C', 'carbsG', 'macro-carbs'],
    ['F', 'fatG', 'macro-fat'],
  ].map(([letter, field, className]) => (
    // A no-break space, so "F 22g" never splits across two lines
    <span key={field} className={className}>
      {letter}&nbsp;{Math.round(total(foods, field) * 10) / 10}g
    </span>
  ));

// A filled bar: `value` out of `max`, full once it goes over
export function Meter({ value, max }) {
  return (
    <div className="meter" aria-hidden="true">
      <span style={{ '--v': Math.min(1, value / max) }} />
    </div>
  );
}

// Protein, carbs and fat, each in its colour: eaten out of the goal. One copy for the dashboard's
// card and the share image, so the two look the same
export function MacroTiles({ entries, target }) {
  return (
    <dl className="macro-tiles">
      {MACROS.map(([label, field]) => (
        <div key={field}>
          <dt>{label}</dt>
          <dd>
            <strong>{Math.round(total(entries, field))}</strong>
            <span>/ {target[field]} g</span>
          </dd>
          <Meter value={total(entries, field)} max={target[field]} />
        </div>
      ))}
    </dl>
  );
}

// A circle that fills clockwise from the top: `value` out of `max`, with `children` in the middle
export function Ring({ value, max, big, children }) {
  return (
    <div className={`ring${big ? ' big' : ''}`}>
      <svg viewBox="0 0 168 168" aria-hidden="true">
        <circle className="ring-track" cx="84" cy="84" r="78" />
        {/* Left out at 0, where its round end would still draw a dot */}
        {value > 0 && (
          <circle
            className="ring-fill"
            cx="84"
            cy="84"
            r="78"
            pathLength="100"
            style={{ '--v': Math.min(1, value / max) }}
          />
        )}
      </svg>
      <div className="ring-label">{children}</div>
    </div>
  );
}

// The ring with what's left in the middle, and the goal and what's eaten beside it.
// One copy for the Calories page (big) and the dashboard's card, so their words can't drift apart
export function RingSummary({ eaten, goal, big }) {
  return (
    <div className="ring-summary">
      <Ring value={eaten} max={goal} big={big}>
        <span className="ring-value">
          <Odometer text={Math.abs(goal - eaten).toLocaleString()} />
        </span>
        <span className="eyebrow">{eaten > goal ? 'kcal over' : 'kcal left'}</span>
      </Ring>
      <dl className="figures">
        <div>
          <dt className="eyebrow">Goal</dt>
          <dd>{goal.toLocaleString()}</dd>
        </div>
        <div>
          <dt className="eyebrow">Eaten</dt>
          <dd>
            <Odometer text={eaten.toLocaleString()} />
          </dd>
        </div>
      </dl>
    </div>
  );
}

// The day as a picture to share, laid out like the workout one (see .share-card in index.css):
// eaten against the goal, the macros, then each meal's foods
const CaloriesShareCard = forwardRef(function CaloriesShareCard({ date, entries, target }, ref) {
  const eaten = total(entries, 'kcal');
  const kcal = (n) => `${Math.round(n).toLocaleString()} kcal`;
  const stats = [
    ['Eaten', kcal(eaten)],
    ['Goal', kcal(target.kcal)],
    [eaten > target.kcal ? 'Over' : 'Left', kcal(Math.abs(target.kcal - eaten))],
  ];

  return (
    <div ref={ref} className="share-card">
      <header>
        <p className="eyebrow">
          {dateText(`${date}T12:00:00`, {
            weekday: 'long',
            day: 'numeric',
            month: 'long',
            year: 'numeric',
          })}
        </p>
        <h1 className="share-title">Calories</h1>
      </header>

      <dl className="share-stats">
        {stats.map(([label, value]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>

      <MacroTiles entries={entries} target={target} />

      <ol className="share-sections">
        {MEALS.map(([meal, label]) => {
          const foods = entries.filter((e) => e.meal === meal);
          return (
            foods.length > 0 && (
              <li key={meal}>
                <h2>
                  {label}
                  <span className="share-muted">{kcal(total(foods, 'kcal'))}</span>
                </h2>
                <ul className="share-rows">
                  {foods.map((f) => (
                    <li key={f.id}>
                      {f.name}
                      <span className="share-muted">{kcal(f.kcal)}</span>
                    </li>
                  ))}
                </ul>
              </li>
            )
          );
        })}
      </ol>

      <footer className="share-foot">
        <span className="nav-brand">
          <img className="logo-mark" src={logo} alt="" />
          BarMetric
        </span>
        barmetric.app
      </footer>
    </div>
  );
});

// Today's calories: what's left, the macros, then each meal
export default function CaloriesScreen({ token, plus }) {
  const [editing, setEditing] = useState(false);
  const [date, setDate] = useState(today);
  const [addingTo, setAddingTo] = useState(null); // the meal the food sheet is open for
  const [editingFood, setEditingFood] = useState(null); // the logged food the sheet is editing
  const [error, setError] = useState(''); // a remove that failed
  const [removing, setRemoving] = useState(null); // the entry being deleted
  const mealAction = useSubmit(); // Copy previous day, or Save as meal
  const [actionFor, setActionFor] = useState(''); // date + meal of the card that ran it, for its message
  const [notice, setNotice] = useState('');
  const exporting = useSubmit();
  const [sharing, setSharing] = useState(false); // the share card is drawn only while it's exported
  const cardRef = useRef(null);

  // profile: undefined = loading; null = nothing saved yet
  const {
    data: profile,
    error: profileError,
    reload: reloadProfile,
  } = useLoad(() => getHealth(token), [token]);
  // { date, entries, before } for the day last loaded. The day before too, so "Copy previous day"
  // only shows on a meal that has something to copy; it's only for that button, so if it fails the
  // day still shows, without the button
  const {
    data: day,
    error: dayError,
    reload: reloadDay,
  } = useLoad(
    () =>
      Promise.all([getFood(token, date), getFood(token, addDays(date, -1)).catch(() => [])]).then(
        ([entries, before]) => ({ date, entries, before }),
      ),
    [token, date],
  );
  const shownError = error || dayError || profileError || exporting.message;

  const target = profile && targets(profile);
  // Another day's entries are not shown while this day's are loading
  const entries = day?.date === date ? day.entries : null;
  const sum = (field) => total(entries ?? [], field);
  const eaten = sum('kcal');

  async function remove(id) {
    setRemoving(id);
    setError('');
    try {
      await deleteFood(token, id);
      reloadDay();
    } catch (err) {
      setError(err.message);
    } finally {
      setRemoving(null);
    }
  }

  // A meal's foods from the day before, logged again: the same breakfast as yesterday in one tap
  function copyPrevious(meal) {
    setActionFor(date + meal);
    setNotice('');
    mealAction.run(async () => {
      const before = (await getFood(token, addDays(date, -1))).filter((e) => e.meal === meal);
      if (!before.length) throw new Error('Nothing was logged in this meal the day before.');
      await addFoods(token, { date, meal, foods: before });
      reloadDay();
    });
  }

  // Keeps a meal's foods as one saved meal, named after them, to log again from the food sheet
  function saveAsMeal(meal, foods) {
    setActionFor(date + meal);
    setNotice('');
    mealAction.run(async () => {
      await saveMeal(token, { name: mealName(foods), foods });
      setNotice('Saved to My foods. Log it again from + Add food.');
    });
  }

  // The day as a PNG: the share sheet in the phone apps, a download on the web. The card is drawn
  // first (flushSync), and taken away after, so the page never holds each food twice
  function exportImage() {
    exporting.run(async () => {
      flushSync(() => setSharing(true));
      try {
        await exportCardImage(cardRef.current, { name: `calories-${date}` });
      } finally {
        setSharing(false);
      }
    });
  }

  if (profile === undefined) {
    return (
      <main className="admin-content">
        <ErrorMsg>{profileError}</ErrorMsg>
        {!profileError && <p className="msg">Loading…</p>}
      </main>
    );
  }

  if (!target || editing) {
    return (
      <main className="admin-content calories">
        <button
          className="ghost-btn back-btn"
          type="button"
          // Editing goes back to the day it came from; a first visit has no day yet, so the page before
          onClick={() => (target ? setEditing(false) : window.history.back())}
        >
          <ChevronLeft size={18} /> Back
        </button>
        <div className="page-head">
          <h1 className="page-title">Calories</h1>
        </div>
        <ProfileForm
          token={token}
          profile={profile}
          today={today()}
          onSaved={() => {
            setEditing(false);
            reloadProfile();
          }}
          onCancel={() => setEditing(false)}
        />
      </main>
    );
  }

  const isToday = date === today();

  return (
    <main className="admin-content calories">
      <div className="page-head">
        <div>
          <p className="eyebrow">
            {dateText(`${date}T12:00:00`, { weekday: 'short', day: 'numeric', month: 'short' })}
          </p>
          <h1 className="page-title">{isToday ? 'Today' : 'Calories'}</h1>
        </div>
        <div className="head-actions">
          <button
            className="outline-btn icon"
            type="button"
            aria-label="Previous day"
            onClick={() => setDate(addDays(date, -1))}
          >
            <ChevronLeft size={18} />
          </button>
          <button
            className="outline-btn icon"
            type="button"
            aria-label="Next day"
            disabled={isToday}
            onClick={() => setDate(addDays(date, 1))}
          >
            <ChevronRight size={18} />
          </button>
          <button className="outline-btn" type="button" onClick={() => setEditing(true)}>
            <Sliders size={18} />
            Edit target
          </button>
          <button
            className="outline-btn"
            type="button"
            disabled={!entries || exporting.loading}
            onClick={exportImage}
          >
            {exporting.loading ? 'Preparing…' : 'Export image'}
          </button>
        </div>
      </div>
      <ErrorMsg>{shownError}</ErrorMsg>

      <section className="card" aria-label="Summary">
        <RingSummary eaten={eaten} goal={target.kcal} big />
        <dl className="macros">
          {MACROS.map(([label, field]) => (
            <div key={field}>
              <dt>{label}</dt>
              <Meter value={sum(field)} max={target[field]} />
              <dd>
                {Math.round(sum(field))} / {target[field]} g
              </dd>
            </div>
          ))}
        </dl>
      </section>

      {entries === null && !dayError && <p className="msg">Loading…</p>}
      {entries &&
        MEALS.map(([meal, label]) => {
          const foods = entries.filter((e) => e.meal === meal);
          const copyable = day.before.some((e) => e.meal === meal);
          return (
            <section className="card" key={meal} aria-label={label}>
              <div className="panel-head">
                <h2 className="card-title">{label}</h2>
                <span className="row-sub">
                  {total(foods, 'kcal')} kcal · {macros(foods)}
                </span>
              </div>
              {foods.length > 0 && (
                <ul className="list">
                  {foods.map((f) => (
                    <li className="food-row" key={f.id}>
                      <span className="row-text">
                        {f.name}
                        <span className="row-sub">
                          {f.kcal} kcal · {macros([f])}
                        </span>
                      </span>
                      <button
                        className="ghost-btn"
                        type="button"
                        aria-label={`Edit ${f.name}`}
                        onClick={() => setEditingFood(f)}
                      >
                        Edit
                      </button>
                      <button
                        className="ghost-btn danger"
                        type="button"
                        aria-label={`Remove ${f.name}`}
                        onClick={() => remove(f.id)}
                        disabled={removing !== null}
                      >
                        {removing === f.id ? 'Removing…' : 'Remove'}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              <div className="meal-actions">
                <button className="add-btn" type="button" onClick={() => setAddingTo(meal)}>
                  + Add food
                </button>
                {(foods.length > 0 || copyable) && (
                  <button
                    className="outline-btn"
                    type="button"
                    disabled={mealAction.loading}
                    onClick={() => (foods.length ? saveAsMeal(meal, foods) : copyPrevious(meal))}
                  >
                    {mealAction.loading && actionFor === date + meal
                      ? foods.length
                        ? 'Saving…'
                        : 'Copying…'
                      : foods.length
                        ? 'Save as meal'
                        : 'Copy previous day'}
                  </button>
                )}
              </div>
              {actionFor === date + meal && (
                <>
                  <ErrorMsg>{mealAction.message}</ErrorMsg>
                  {notice && (
                    <p className="msg success" role="status">
                      {notice}
                    </p>
                  )}
                </>
              )}
            </section>
          );
        })}

      {entries && <SwapsCard token={token} date={date} entries={entries} onChanged={reloadDay} />}

      <WaterCard token={token} date={date} />

      <WeightCard
        token={token}
        date={date}
        isToday={isToday}
        // The calorie target is worked out from the latest weight
        onLogged={reloadProfile}
      />

      {sharing && entries && (
        // Never seen: off to the side, only here so the export can turn it into an image
        <div style={{ position: 'fixed', left: -99999, top: 0 }} aria-hidden="true">
          <CaloriesShareCard ref={cardRef} date={date} entries={entries} target={target} />
        </div>
      )}

      {(addingTo || editingFood) && (
        <FoodSheet
          token={token}
          plus={plus}
          date={date}
          meal={editingFood?.meal ?? addingTo}
          food={editingFood}
          onAdded={() => {
            setAddingTo(null);
            setEditingFood(null);
            reloadDay();
          }}
          onClose={() => {
            setAddingTo(null);
            setEditingFood(null);
          }}
        />
      )}
    </main>
  );
}
