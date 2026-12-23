import { forwardRef, useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { addFoods, deleteFood, getFood, getHealth, saveMeal } from './api';
import Brand from './Brand';
import CalorieSteps from './CalorieSteps';
import DeleteHealthData from './DeleteHealthData';
import ErrorMsg from './ErrorMsg';
import Notice from './Notice';
import { exportCardImage } from './ExportImage';
import FoodSheet from './FoodSheet';
import Meal from './Meal';
import MoreMenu from './MoreMenu';
import { Calendar } from './icons';
import Odometer from './Odometer';
import { drop, onOutboxChange, useRefused } from './outbox';
import ProfileForm from './ProfileForm';
import { recipesShown } from './recipes';
import Skeleton from './Skeleton';
import targets from './targets';
import { loadDay, MACROS, MEALS, mealName, total } from './meals';
import useSubmit from './useSubmit';
import SwapsCard from './SwapsCard';
import TargetNote from './TargetNote';
import WaterCard from './WaterCard';
import { addDays, dateText } from './week';
import useLoad from './useLoad';
import useToday from './useToday';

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

// The Calories page's ring with what's left in the middle, and what's eaten out of the goal under it
export function RingSummary({ eaten, goal }) {
  return (
    <div className="ring-summary">
      <Ring value={eaten} max={goal} big>
        <span className="ring-value">
          <Odometer text={Math.abs(goal - eaten).toLocaleString()} />
        </span>
        <span className="eyebrow">{eaten > goal ? 'kcal over' : 'kcal left'}</span>
      </Ring>
      <p className="ring-eaten">
        Eaten{' '}
        <strong>
          <Odometer text={eaten.toLocaleString()} />
        </strong>{' '}
        of <strong>{goal.toLocaleString()}</strong>
      </p>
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
        repnetic.app
      </footer>
    </div>
  );
});

// Today's calories: what's left, the macros, then each meal
export default function CaloriesScreen({ token, plus, onOpenRecipes }) {
  const [editing, setEditing] = useState(false);
  const today = useToday();
  // A past day picked, or null for today, which moves on by itself after midnight
  const [picked, setPicked] = useState(null);
  const date = picked ?? today;
  const setDate = (day) => setPicked(day && day < today ? day : null);
  const [addingTo, setAddingTo] = useState(null); // the meal the food sheet is open for
  // The logged food the sheet is editing, with its day: midnight mustn't move it to the next one
  const [editingFood, setEditingFood] = useState(null);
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
      setNotice('Saved to My foods. Tap + on a meal to log it again.');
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
    <div className={target ? 'day-recipes' : 'group'}>
      <button className="row" type="button" onClick={onOpenRecipes}>
        <span className="row-text">
          <span className="meal-title">Recipes</span>
          <span className="row-sub">
            {plus === undefined ? (
              <span className="skeleton-text" aria-hidden="true">
                Your own and high-protein ones
              </span>
            ) : plus ? (
              'Your own and high-protein ones'
            ) : (
              'Part of Repnetic Plus'
            )}
          </span>
        </span>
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

  // Deleting the health data deletes the food log too, so the day loads again
  const saved = () => {
    setEditing(false);
    reloadProfile();
    reloadDay();
  };
  if (!target || editing) {
    return (
      <main className="admin-content calories">
        {target && (
          <button className="ghost-btn back-btn" type="button" onClick={() => setEditing(false)}>
            Back
          </button>
        )}
        <div className="page-head">
          <h1 className="page-title">Calories</h1>
        </div>
        {refusedNote}
        {target ? (
          <ProfileForm
            token={token}
            profile={profile}
            today={today}
            onSaved={saved}
            onCancel={() => setEditing(false)}
          />
        ) : (
          <>
            <CalorieSteps token={token} profile={profile} today={today} onSaved={saved} />
            {recipes}
            {profile && <DeleteHealthData token={token} onDeleted={saved} />}
          </>
        )}
      </main>
    );
  }

  const isToday = date === today;

  const dayName = dateText(`${date}T12:00:00`, {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  });

  return (
    <main className="admin-content calories day">
      <div className="page-head">
        <div>
          <p className="eyebrow">{dayName}</p>
          <h1 className="page-title">{isToday ? 'Today' : 'Calories'}</h1>
        </div>
        <div className="head-actions">
          <button
            className="outline-btn step"
            type="button"
            aria-label="Previous day"
            onClick={() => setDate(addDays(date, -1))}
          >
            Prev
          </button>
          {/* The date box lies unseen over the icon, so a tap opens the phone's own calendar */}
          <label className="outline-btn icon day-pick">
            <Calendar size={18} />
            <input
              type="date"
              aria-label="Pick a day"
              max={today}
              value={date}
              onChange={(e) => setDate(e.target.value)}
              // On a computer a click only opens it on the box's own small icon, which is hidden
              onClick={(e) => e.currentTarget.showPicker?.()}
            />
          </label>
          <button
            className="outline-btn step"
            type="button"
            aria-label="Next day"
            disabled={isToday}
            onClick={() => setDate(addDays(date, 1))}
          >
            Next
          </button>
          {/* Used now and then, so in the ⋯ menu */}
          {exporting.loading ? (
            <span className="hint">Preparing…</span>
          ) : (
            <MoreMenu
              name={dayName}
              actions={[
                [
                  'Edit target',
                  () => setEditing(true),
                  false,
                  false,
                  `${target.kcal.toLocaleString()} kcal`,
                ],
                ['Export image', exportImage, false, !entries],
              ]}
            />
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

      {target.raised && (
        <section className="card" aria-label="About your target">
          <TargetNote target={target} />
        </section>
      )}

      <div className="day-list">
        {(entries || !dayError) &&
          MEALS.map(([meal, label]) => {
            const foods = entries?.filter((e) => e.meal === meal);
            const copyable = foods?.length === 0 && day.before.some((e) => e.meal === meal);
            const busy = mealAction.loading && actionFor === date + meal;
            return (
              <Meal
                // By day too, so a menu left open doesn't stay for another day's meal
                key={date + meal}
                label={label}
                foods={foods}
                busy={busy && !copyable}
                onAdd={() => setAddingTo(meal)}
                actions={[
                  ['Save as meal', () => saveAsMeal(meal, foods), false, mealAction.loading],
                ]}
                foodActions={(f) => [
                  ['Edit', () => setEditingFood({ food: f, date })],
                  ['Remove', () => remove(f), true, removal.loading],
                ]}
              >
                {copyable && (
                  <button
                    className="link-btn meal-copy"
                    type="button"
                    disabled={mealAction.loading}
                    onClick={() => copyPrevious(meal)}
                  >
                    {busy ? 'Copying…' : 'Copy previous day'}
                  </button>
                )}
                {actionFor === date + meal && (
                  <>
                    <ErrorMsg>{mealAction.message}</ErrorMsg>
                    <Notice>{notice}</Notice>
                  </>
                )}
              </Meal>
            );
          })}
        {recipes}
      </div>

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
          date={editingFood?.date ?? date}
          meal={editingFood?.food.meal ?? addingTo}
          food={editingFood?.food}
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
