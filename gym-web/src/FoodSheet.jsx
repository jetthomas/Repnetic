import { useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import {
  addFood,
  addFoods,
  deleteSavedMeal,
  getRecipes,
  lookupBarcode,
  saveMeal,
  updateFood,
} from './api';
import BarcodeScanner from './BarcodeScanner';
import { matchFoods } from './commonFoods';
import ErrorMsg from './ErrorMsg';
import Field from './Field';
import { loadRecentFood, loadSavedMeals } from './foodCache';
import MacroLine from './MacroLine';
import { forGrams, MEALS, total } from './meals';
import { decimal, digits, rangeCheck } from './numberInput';
import { queueFood } from './outbox';
import { readyMadeShown, recipesShown, RECIPES, serving } from './recipes';
import UpgradeDialog from './UpgradeDialog';
import useModal from './useModal';
import useSubmit from './useSubmit';
import useLoad from './useLoad';

// Adds one food to a meal (type it in, or tap a saved one or one logged before), or edits `food`,
// one already logged. With `onPick(foods)` it picks a recipe's ingredients instead (RecipeEditor.jsx):
// the foods are handed back, not logged. With no token (offline mode) foods wait on this phone
// (outbox.js), and what needs the server (scanning, My foods changes) is left out
export default function FoodSheet({ token, plus, date, meal, onAdded, onClose, food, onPick }) {
  const ref = useModal();
  // Shortcuts: the form works without them, so a failure just leaves them out. Offline, the copies
  // from the last download (foodCache.js). Recent: only foods logged to this meal before
  const recent =
    useLoad(() => loadRecentFood(token, meal), [token, meal], `recent-food-${meal}`).data ?? [];
  // My foods: saved meals, and single foods kept with the tick box
  const { data: saved = [], setData: setSaved } = useLoad(
    () => loadSavedMeals(token),
    [token],
    'saved-meals',
  );
  // Recipes (Plus), a serving at a time: the member's own, then the ready-made ones for this meal unless
  // they're switched off. Only when logging, not when editing a food or picking a recipe's ingredients,
  // and not when the member switched recipes off in Account
  const listRecipes = !food && !onPick && recipesShown();
  const mine =
    useLoad(
      () => (plus && listRecipes ? getRecipes(token) : null),
      [token, plus, listRecipes],
      'recipes',
    ).data ?? [];
  const recipes =
    plus && listRecipes
      ? [...mine, ...(readyMadeShown() ? RECIPES.filter((r) => r.meal === meal) : [])]
      : [];
  const [keep, setKeep] = useState(false); // "Save to My foods"
  const kept = useRef(false); // already saved, so a retry after the add failed doesn't save it twice
  const [scanning, setScanning] = useState(false);
  const [upgrading, setUpgrading] = useState(false);
  const { loading, message, setMessage, run } = useSubmit();
  const [name, setName] = useState(food?.name ?? '');
  const [kcal, setKcal] = useState(food ? String(food.kcal) : '');
  const [protein, setProtein] = useState(food ? String(food.proteinG) : '');
  const [carbs, setCarbs] = useState(food ? String(food.carbsG) : '');
  const [fat, setFat] = useState(food ? String(food.fatG) : '');
  const [kcalTyped, setKcalTyped] = useState(Boolean(food));
  // A scanned food as the API gives it, per 100 g, so its grams can be changed; null = not scanned
  const [per100, setPer100] = useState(null);
  const [grams, setGrams] = useState('100');
  const gramsRef = useRef(null);
  // Popular foods like the name typed. None once one fills the form: its name ends "(118 g)"
  const suggestions = matchFoods(name);

  const setMacro = (set, field) =>
    decimal((value) => {
      set(value);
      if (kcalTyped) return;
      const g = { protein, carbs, fat, [field]: value };
      const total = 4 * Number(g.protein) + 4 * Number(g.carbs) + 9 * Number(g.fat);
      // Whole calories: the API takes kcal as a whole number
      setKcal(total ? String(Math.round(total)) : '');
    });

  function add(f, keepIt = false) {
    run(async () => {
      if (keepIt && !kept.current) {
        await saveMeal(token, { name: f.name, foods: [f] });
        kept.current = true;
      }
      if (onPick) return onPick([f]);
      if (food) await updateFood(token, food.id, { date, meal, ...f });
      else if (!token) queueFood(token, { date, meal, ...f });
      else await addFood(token, { date, meal, ...f });
      onAdded();
    });
  }

  function handleSubmit(event) {
    event.preventDefault();
    add(
      {
        name,
        kcal: Number(kcal),
        proteinG: Number(protein),
        carbsG: Number(carbs),
        fatG: Number(fat),
      },
      keep,
    );
  }

  // Every food in a saved meal, into this meal in one go
  function addSaved(m) {
    if (onPick) return onPick(m.foods);
    run(async () => {
      if (token) await addFoods(token, { date, meal, foods: m.foods });
      else for (const f of m.foods) queueFood(token, { date, meal, ...f });
      onAdded();
    });
  }

  // Gone at once; back in its place if the delete fails
  function removeSaved(meal) {
    const at = saved.indexOf(meal);
    run(async () => {
      setSaved((list) => list.filter((m) => m.id !== meal.id));
      try {
        await deleteSavedMeal(token, meal.id);
      } catch (err) {
        setSaved((list) => list.toSpliced(at, 0, meal));
        throw err;
      }
    });
  }

  // Fills the form with `g` grams of a scanned food (forGrams in meals.js); `current` is the name
  // in the box, which keeps anything the member typed
  function fillGrams(food, g, current) {
    const f = forGrams(food, g, current);
    setName(f.name);
    setKcal(String(f.kcal));
    setProtein(String(f.proteinG));
    setCarbs(String(f.carbsG));
    setFat(String(f.fatG));
  }

  // Fills the form with a popular food (commonFoods.js) at its usual portion, the grams the member
  // can change, like a scanned packet. From the keyboard, focus moves on to Grams as the list it was
  // in has gone; a tap leaves the phone's keyboard down, so Add is in reach
  function pick(f, event) {
    flushSync(() => {
      setPer100(f);
      setGrams(String(f.grams));
      fillGrams(f, f.grams);
    });
    if (event.detail === 0) gramsRef.current.focus();
  }

  // Fills the form from a scanned packet at 100 g; the member sets the grams they ate and taps Add.
  // false tells the scanner the food database has no match, so it says so and offers to scan again
  async function scanned(code) {
    let found;
    try {
      found = await lookupBarcode(token, code);
    } catch (err) {
      if (err.status === 404) return false;
      setScanning(false);
      setMessage(err.message);
      return;
    }
    // Drawn at once, so Grams eaten is there to focus: it's what the member changes next
    flushSync(() => {
      setScanning(false);
      setPer100(found);
      setGrams('100');
      fillGrams(found, 100);
    });
    gramsRef.current.focus();
  }

  const macros = [
    ['food-protein', 'Protein (g)', protein, setProtein, 'protein'],
    ['food-carbs', 'Carbs (g)', carbs, setCarbs, 'carbs'],
    ['food-fat', 'Fat (g)', fat, setFat, 'fat'],
  ];

  return (
    <>
      <dialog ref={ref} className="sheet picker" aria-labelledby="food-title" onCancel={onClose}>
        <form onSubmit={handleSubmit}>
          {/* Which meal it goes to, as the dashboard opens it with no meal card in sight */}
          <h2 id="food-title">
            {food
              ? 'Edit food'
              : onPick
                ? 'Add ingredient'
                : `Add food to ${MEALS.find(([m]) => m === meal)?.[1] ?? 'today'}`}
          </h2>
          <Field
            // Not "food-name": iPhones see "name" and offer the member's own contact card
            id="food-item"
            label="Food"
            className={token ? 'field with-scan' : 'field'}
            error={name.trim() ? '' : 'Enter a name for the food.'}
            required
            maxLength={100}
            // The browser's own list of past entries would cover the popular foods below
            autoComplete="off"
            value={name}
            onChange={(e) => setName(e.target.value)}
          >
            {/* Beside Food, where a member looks to add a food; free members get the upgrade pop-up */}
            {token && (
              <button
                className={plus ? 'scan-btn' : 'scan-btn locked'}
                type="button"
                aria-label="Scan a barcode"
                aria-describedby={plus ? undefined : 'scan-tip'}
                onClick={() => (plus ? setScanning(true) : setUpgrading(true))}
              >
                <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
                  <path
                    d="M3 7V4h3M18 4h3v3M21 17v3h-3M6 20H3v-3M7 8v8M10 8v8M13 8v8M17 8v8"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.75"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
                {/* Free members: greyed out with a small lock on the corner */}
                {!plus && (
                  <svg className="scan-lock" viewBox="0 0 24 24" aria-hidden="true">
                    <rect x="5" y="11" width="14" height="10" rx="2" fill="currentColor" />
                    <path
                      d="M8 11V7a4 4 0 0 1 8 0v4"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2.5"
                    />
                  </svg>
                )}
                {!plus && (
                  <span id="scan-tip" className="tip" role="tooltip">
                    Subscribe to BarMetric Plus to scan barcodes
                  </span>
                )}
              </button>
            )}
            {suggestions.length > 0 && (
              <div className="group drop-in">
                {suggestions.map((f) => (
                  <button className="row" type="button" key={f.name} onClick={(e) => pick(f, e)}>
                    <span className="row-text">
                      {f.name}
                      <span className="row-sub">
                        {forGrams(f, f.grams).kcal} kcal in {f.grams} g
                      </span>
                    </span>
                  </button>
                ))}
              </div>
            )}
          </Field>
          {per100 && (
            <div className="field">
              <label htmlFor="food-grams">Grams eaten</label>
              <input
                id="food-grams"
                ref={gramsRef}
                inputMode="numeric"
                value={grams}
                onChange={(e) => {
                  const g = e.target.value;
                  // Up to 999 g, so the name's "(999 g)" still fits the API's 100 characters
                  if (!/^\d{0,3}$/.test(g)) return;
                  setGrams(g);
                  if (Number(g) > 0) fillGrams(per100, Number(g), name);
                }}
              />
            </div>
          )}
          <Field
            id="food-kcal"
            label="Calories"
            {...(kcal === ''
              ? { error: 'Enter the calories.' }
              : rangeCheck(kcal, 0, 10_000, 'Calories must be 0 to 10,000.'))}
            required
            inputMode="numeric"
            value={kcal}
            onChange={digits((v) => {
              setKcal(v);
              setKcalTyped(v !== '');
            })}
          />
          <div className="field-pair">
            {macros.map(([id, label, value, set, field]) => (
              <Field
                key={id}
                id={id}
                label={label}
                {...rangeCheck(value, 0, 2000, 'Must be 2,000 g or less.')}
                inputMode="decimal"
                value={value}
                onChange={setMacro(set, field)}
              />
            ))}
          </div>
          {!food && token && (
            <label className="check">
              <input type="checkbox" checked={keep} onChange={(e) => setKeep(e.target.checked)} />
              Save to My foods
            </label>
          )}
          <ErrorMsg>{message}</ErrorMsg>
          <div className="sheet-actions">
            <button className="pill-btn" type="button" onClick={onClose}>
              Cancel
            </button>
            <button className="pill-btn filled" type="submit" disabled={loading}>
              {loading ? 'Saving…' : food ? 'Save' : 'Add'}
            </button>
          </div>
        </form>
        {recipes.length > 0 && (
          <>
            <h3 className="group-title">Recipes</h3>
            <div className="group">
              {recipes.map((r) => {
                const one = serving(r);
                return (
                  <div className="row static" key={r.id ?? r.name}>
                    <span className="row-text">
                      {r.name}
                      <span className="row-sub">
                        A serving: <MacroLine foods={[one]} className="" />
                      </span>
                    </span>
                    <button
                      className="ghost-btn"
                      type="button"
                      aria-label={`Add a serving of ${r.name}`}
                      disabled={loading}
                      onClick={() => add(one)}
                    >
                      Add
                    </button>
                  </div>
                );
              })}
            </div>
          </>
        )}
        {/* Not while editing: Add would log new foods instead of changing the one being edited */}
        {!food && saved.length > 0 && (
          <>
            <h3 className="group-title">My foods</h3>
            <div className="group">
              {saved.map((m) => (
                <div className="row static" key={m.id}>
                  <span className="row-text">
                    {m.name}
                    <span className="row-sub">
                      {total(m.foods, 'kcal')} kcal
                      {m.foods.length > 1 && ` in ${m.foods.length} foods`}
                    </span>
                  </span>
                  <button
                    className="ghost-btn"
                    type="button"
                    aria-label={`Add ${m.name}`}
                    disabled={loading}
                    onClick={() => addSaved(m)}
                  >
                    Add
                  </button>
                  {token && (
                    <button
                      className="ghost-btn danger"
                      type="button"
                      aria-label={`Remove ${m.name} from My foods`}
                      disabled={loading}
                      onClick={() => removeSaved(m)}
                    >
                      Remove
                    </button>
                  )}
                </div>
              ))}
            </div>
          </>
        )}
        {/* Not while editing: one tap would turn the food being edited into this one */}
        {!food && recent.length > 0 && (
          <>
            <h3 className="group-title">Recent</h3>
            <div className="group">
              {recent.map((f) => (
                <button
                  className="row"
                  type="button"
                  key={`${f.name}${f.kcal}${f.proteinG}${f.carbsG}${f.fatG}`}
                  disabled={loading}
                  onClick={() => add(f)}
                >
                  <span className="row-text">
                    {f.name}
                    <span className="row-sub">{f.kcal} kcal</span>
                  </span>
                </button>
              ))}
            </div>
          </>
        )}
      </dialog>
      {/* Beside the sheet, not inside it, so closing the pop-up with Esc doesn't close the sheet too */}
      {upgrading && <UpgradeDialog token={token} onClose={() => setUpgrading(false)} />}
      {scanning && <BarcodeScanner onCode={scanned} onClose={() => setScanning(false)} />}
    </>
  );
}
