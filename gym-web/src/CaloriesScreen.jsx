import { forwardRef, useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { addFoods, deleteFood, getFood, getHealth, saveMeal } from './api';
import Brand from './Brand';
import ErrorMsg from './ErrorMsg';
import Notice from './Notice';
import { exportCardImage } from './ExportImage';
import FoodSheet from './FoodSheet';
import MacroLine from './MacroLine';
import MoreMenu from './MoreMenu';
import { ChevronLeft, ChevronRight, Sliders } from './icons';
import Odometer from './Odometer';
import { drop, onOutboxChange, useRefused } from './outbox';
import ProfileForm from './ProfileForm';
import { recipesShown } from './recipes';
import Skeleton from './Skeleton';
import targets from './targets';
import { loadDay, MACROS, MEALS, mealName, total } from './meals';
import useSubmit from './useSubmit';
import SwapsCard from './SwapsCard';
import WaterCard from './WaterCard';
import { addDays, dateText, dayKey } from './week';
import useLoad from './useLoad';

const today = () => dayKey(new Date());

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

// The Calories page's ring with what's left in the middle, and the goal and what's eaten beside it
export function RingSummary({ eaten, goal }) {
  return (
    <div className="ring-summary">
      <Ring value={eaten} max={goal} big>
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
        <Brand />
        barmetric.app
      </footer>
    </div>
  );
});

// Today's calories: what's left, the macros, then each meal
export default function CaloriesScreen({ token, plus, onOpenRecipes }) {
  const [editing, setEditing] = useState(false);
  const [date, setDate] = useState(today);
  const [addingTo, setAddingTo] = useState(null); // the meal the food sheet is open for
  const [editingFood, setEditingFood] = useState(null); // the logged food the sheet is editing
  const removal = useSubmit(); // a remove; its message if it failed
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
  } = useLoad(() => getHealth(token), [token], 'health');
  // { date, entries, before } for the day last loaded (loadDay in meals.js)
  const {
    data: day,
    error: dayError,
    setData: setDay,
    reload: reloadDay,
  } = useLoad(() => loadDay(token, date), [token, date], `day-${date}`);
  const shownError = removal.message || dayError || profileError || exporting.message;
  // A food logged offline uploaded (outbox.js), maybe after the day loaded: load it again
  useEffect(() => onOutboxChange(reloadDay), [reloadDay]);
  // Why the server refused one; only a full day or one over a year old, which can't be fixed
  const refused = useRefused(token, 'food');
  // On the target form too, or a member with no target would never see it
  const refusedNote = refused && (
    <>
      <ErrorMsg>{`A food logged with no signal couldn't be saved: ${refused}`}</ErrorMsg>
      <button className="link-btn danger" type="button" onClick={() => drop(token, 'food')}>
        Discard it
      </button>
    </>
  );

  const target = profile && targets(profile);
  // Another day's entries are not shown while this day's are loading
  const entries = day?.date === date ? day.entries : null;
  const sum = (field) => total(entries ?? [], field);
  const eaten = sum('kcal');

  // Gone at once. If the delete fails it's back where it was, unless another day is showing by then
  function remove(entry) {
    const shown = day.date;
    const at = day.entries.indexOf(entry);
    removal.run(async () => {
      setDay((d) => ({ ...d, entries: d.entries.filter((e) => e.id !== entry.id) }));
      try {
        await deleteFood(token, entry.id);
      } catch (err) {
        setDay((d) =>
          d.date === shown ? { ...d, entries: d.entries.toSpliced(at, 0, entry) } : d,
        );
        throw err;
      }
      reloadDay();
    });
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

  // Recipes lives here, not in the tab bar: a serving of one is logged like any food. Before a target
  // is set too, so recipes don't wait on it. None if the member switched recipes off in Account
  const recipes = recipesShown() && (
    <div className="group">
      <button className="row" type="button" onClick={onOpenRecipes}>
        <span className="row-text">
          Recipes
          <span className="row-sub">
            {plus === undefined ? (
              <span className="skeleton-text" aria-hidden="true">
                Your own and high-protein ones
              </span>
            ) : plus ? (
              'Your own and high-protein ones'
            ) : (
              'Part of BarMetric Plus'
            )}
          </span>
        </span>
        <ChevronRight />
      </button>
    </div>
  );

  if (profile === undefined) {
    return (
      <main className="admin-content">
        <ErrorMsg>{profileError}</ErrorMsg>
        {!profileError && <Skeleton cards={3} />}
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
        {refusedNote}
        <ProfileForm
          token={token}
          profile={profile}
          today={today()}
          onSaved={() => {
            setEditing(false);
            reloadProfile();
            // Deleting the health data deletes the food log too
            reloadDay();
          }}
          onCancel={() => setEditing(false)}
        />
        {!target && recipes}
      </main>
    );
  }

  const isToday = date === today();

  const dayName = dateText(`${date}T12:00:00`, {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  });

  return (
    <main className="admin-content calories">
      <div className="page-head">
        <div>
          <p className="eyebrow">{dayName}</p>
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
          {/* Used now and then, so in the ⋯ menu: on a phone it would wrap onto a row of its own */}
          {exporting.loading ? (
            <span className="hint">Preparing…</span>
          ) : (
            <MoreMenu name={dayName} actions={[['Export image', exportImage, false, !entries]]} />
          )}
        </div>
      </div>
      <ErrorMsg>{shownError}</ErrorMsg>
      {refusedNote}

      {/* waiting: the day's foods are on their way, so what they decide is on grey, not a made-up 0 */}
      <section
        className={entries === null ? 'card hero waiting' : 'card hero'}
        aria-label="Summary"
      >
        <RingSummary eaten={eaten} goal={target.kcal} />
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

      {entries === null && !dayError && <Skeleton cards={2} />}
      {entries &&
        MEALS.map(([meal, label]) => {
          const foods = entries.filter((e) => e.meal === meal);
          const copyable = day.before.some((e) => e.meal === meal);
          const busy = mealAction.loading && actionFor === date + meal;
          return (
            <section className="card" key={meal} aria-label={label}>
              {/* Laid out like a food under it: the totals under the name, the ⋯ at the end */}
              <div className="food-row meal-head">
                <span className="row-text">
                  <h2 className="card-title">{label}</h2>
                  <MacroLine foods={foods} />
                </span>
                {foods.length > 0 &&
                  (busy ? (
                    <span className="hint">Saving…</span>
                  ) : (
                    <MoreMenu
                      name={label}
                      actions={[
                        ['Save as meal', () => saveAsMeal(meal, foods), false, mealAction.loading],
                      ]}
                    />
                  ))}
              </div>
              {foods.length > 0 && (
                <ul className="list">
                  {foods.map((f) => (
                    <li className="food-row" key={f.id}>
                      <span className="row-text">
                        {f.name}
                        <MacroLine foods={[f]} />
                      </span>
                      <MoreMenu
                        name={f.name}
                        actions={[
                          ['Edit', () => setEditingFood(f)],
                          ['Remove', () => remove(f), true, removal.loading],
                        ]}
                      />
                    </li>
                  ))}
                </ul>
              )}
              <div className="meal-actions">
                <button className="outline-btn" type="button" onClick={() => setAddingTo(meal)}>
                  + Add food
                </button>
                {foods.length === 0 && copyable && (
                  <button
                    className="outline-btn"
                    type="button"
                    disabled={mealAction.loading}
                    onClick={() => copyPrevious(meal)}
                  >
                    {busy ? 'Copying…' : 'Copy previous day'}
                  </button>
                )}
              </div>
              {actionFor === date + meal && (
                <>
                  <ErrorMsg>{mealAction.message}</ErrorMsg>
                  <Notice>{notice}</Notice>
                </>
              )}
            </section>
          );
        })}

      {recipes}

      {entries && <SwapsCard token={token} date={date} entries={entries} onChanged={reloadDay} />}

      <WaterCard token={token} date={date} />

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
