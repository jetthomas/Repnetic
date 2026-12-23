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
import { searchFoods, toLibrary } from './commonFoods';
import ErrorMsg from './ErrorMsg';
import Field from './Field';
import { loadRecentFood, loadSavedMeals } from './foodCache';
import { Minus, Plus } from './icons';
import MacroLine from './MacroLine';
import { forGrams, MEALS, mealLabel, servingsName, servingsOf, total } from './meals';
import { decimal, digits, rangeCheck } from './numberInput';
import { queueFood } from './outbox';
import { readyMadeShown, recipesShown, RECIPES, serving } from './recipes';
import UpgradeDialog from './UpgradeDialog';
import { macroKcal } from './targets';
import useModal from './useModal';
import useSubmit from './useSubmit';
import useLoad from './useLoad';

// Up to 20 of a food in one entry
const MAX_SERVINGS = 20;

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
  // How many of the food: the boxes show the totals, and a tap on Recent, My foods or a recipe logs
  // this many too. Not while editing a food, whose boxes are already what was logged
  const [servings, setServings] = useState(1);
  // One serving of what the boxes show, unrounded, so stepping Servings up and down never drifts.
  // Anything typed or filled in is for all the servings, so one is it divided by them
  const [one, setOne] = useState({});
  const boxes = { kcal: setKcal, protein: setProtein, carbs: setCarbs, fat: setFat };
  // A scanned food as the API gives it, per 100 g, so its grams can be changed; null = not scanned
  const [per100, setPer100] = useState(null);
  const [grams, setGrams] = useState('100');
  const gramsRef = useRef(null);
  // Foods like the name typed, until one is picked: the popular ones at once, and the library's once
  // its file is here (kept on the phone with the app's own, so it works with no signal)
  const [searching, setSearching] = useState(false);
  const { data: library } = useLoad(
    () => import('../foods.json').then((file) => toLibrary(file.default)),
    [],
    'food-library',
  );
  // Without the "(118 g)" a food picked before put on the end
  const found = searching
    ? searchFoods(name.replace(/ \(\d+ g\)$/, ''), library)
    : { foods: [], total: 0 };

  // A box's new value, for all the servings
  function put(field, value) {
    setOne((o) => ({ ...o, [field]: value === '' ? null : Number(value) / servings }));
    boxes[field](value);
  }

  // Each box as `n` servings of `base` (one serving); boxes left blank stay blank
  function show(n, base = one) {
    for (const [field, set] of Object.entries(boxes)) {
      const v = base[field];
      if (v == null) continue;
      set(String(field === 'kcal' ? Math.round(v * n) : Math.round(v * n * 100) / 100));
    }
  }

  function step(n) {
    show(n);
    setServings(n);
  }

  const setMacro = (field) =>
    decimal((value) => {
      put(field, value);
      if (kcalTyped) return;
      const g = { protein, carbs, fat, [field]: value };
      const total = macroKcal(Number(g.protein), Number(g.carbs), Number(g.fat));
      // Whole calories: the API takes kcal as a whole number
      put('kcal', total ? String(Math.round(total)) : '');
    });

  // `f` is what's logged; `keepIt`, if given, is the food saved to My foods (one serving)
  function add(f, keepIt = null) {
    run(async () => {
      if (keepIt && !kept.current) {
        await saveMeal(token, { name: keepIt.name, foods: [keepIt] });
        kept.current = true;
      }
      if (onPick) return onPick([f]);
      if (food) await updateFood(token, food.id, { date, meal, ...f });
      else if (!token) queueFood(token, { date, meal, ...f });
      else await addFood(token, { date, meal, ...f });
      onAdded();
    });
  }

  // The boxes as they show, for all the servings; My foods keeps one serving of it
  function handleSubmit(event) {
    event.preventDefault();
    const shown = {
      name: servingsName(name, servings),
      kcal: Number(kcal),
      proteinG: Number(protein),
      carbsG: Number(carbs),
      fatG: Number(fat),
    };
    const g = (field) => Math.round((one[field] ?? 0) * 100) / 100;
    const single =
      servings === 1
        ? { ...shown, name }
        : {
            name,
            kcal: Math.round(one.kcal ?? 0),
            proteinG: g('protein'),
            carbsG: g('carbs'),
            fatG: g('fat'),
          };
    add(shown, keep ? single : null);
  }

  // Every food in a saved meal, into this meal in one go, each times Servings
  function addSaved(m) {
    const foods = m.foods.map((f) => servingsOf(f, servings));
    if (onPick) return onPick(foods);
    run(async () => {
      if (token) await addFoods(token, { date, meal, foods });
      else for (const f of foods) queueFood(token, { date, meal, ...f });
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
  // That many grams is one serving: the boxes show it times Servings
  function fillGrams(food, g, current) {
    setSearching(false);
    const f = forGrams(food, g, current);
    setName(f.name);
    const base = { kcal: f.kcal, protein: f.proteinG, carbs: f.carbsG, fat: f.fatG };
    setOne(base);
    show(servings, base);
  }

  // Fills the form with a food from the search at its usual portion, the grams the member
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

  // A row's calories as a tap would log them: "300 kcal", or "600 kcal for 2"
  const kcalFor = (k) =>
    servings > 1 ? `${Math.round(k * servings)} kcal for ${servings}` : `${k} kcal`;

  const macros = [
    ['food-protein', 'Protein (g)', protein, 'protein'],
    ['food-carbs', 'Carbs (g)', carbs, 'carbs'],
    ['food-fat', 'Fat (g)', fat, 'fat'],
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
                : `Add food to ${MEALS.some(([m]) => m === meal) ? mealLabel(meal) : 'today'}`}
          </h2>
          <Field
            // Not "food-name": iPhones see "name" and offer the member's own contact card
            id="food-item"
            label="Food"
            className={token ? 'field with-scan' : 'field'}
            error={name.trim() ? '' : 'Enter a name for the food.'}
            required
            maxLength={100}
            placeholder={food ? undefined : 'Search foods'}
            // The browser's own list of past entries would cover the foods found below
            autoComplete="off"
            value={name}
            onChange={(e) => {
              setName(e.target.value);
              setSearching(true);
            }}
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
                    Subscribe to Repnetic Plus to scan barcodes
                  </span>
                )}
              </button>
            )}
            {found.total > 0 && (
              <div className="group drop-in">
                {found.foods.map((f) => (
                  <button className="row" type="button" key={f.name} onClick={(e) => pick(f, e)}>
                    <span className="row-text">
                      {f.name}
                      <span className="row-sub">
                        {forGrams(f, f.grams).kcal} kcal in {f.grams} g
                      </span>
                    </span>
                  </button>
                ))}
                {found.total > found.foods.length && (
                  <p className="row-sub found-note">
                    Showing {found.foods.length} of {found.total}. Keep typing to narrow it down.
                  </p>
                )}
              </div>
            )}
            {/* Not before the library is here: it may well have it */}
            {searching && library && !per100 && name.trim().length > 1 && found.total === 0 && (
              <div className="group drop-in found-note" role="status">
                <strong>No “{name.trim()}” found</strong>
                <span className="row-sub">
                  {!food && token
                    ? 'Type its calories in below, and tick Save to My foods to have it next time.'
                    : 'Type its calories in below.'}
                </span>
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
          {!food && (
            <div className="field">
              <div className="servings">
                <span id="servings-label">Servings</span>
                <div className="stepper" role="group" aria-labelledby="servings-label">
                  <button
                    className="step-btn"
                    type="button"
                    aria-label="One fewer serving"
                    disabled={servings === 1}
                    onClick={() => step(servings - 1)}
                  >
                    <Minus />
                  </button>
                  <output aria-live="polite">{servings}</output>
                  <button
                    className="step-btn"
                    type="button"
                    aria-label="One more serving"
                    disabled={servings === MAX_SERVINGS}
                    onClick={() => step(servings + 1)}
                  >
                    <Plus />
                  </button>
                </div>
              </div>
              {servings > 1 && (
                <p className="servings-note">
                  The numbers below are for {servings} servings. A food tapped further down counts
                  as {servings} too.
                </p>
              )}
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
              put('kcal', v);
              setKcalTyped(v !== '');
            })}
          />
          <div className="field-pair">
            {macros.map(([id, label, value, field]) => (
              <Field
                key={id}
                id={id}
                label={label}
                {...rangeCheck(value, 0, 2000, 'Must be 2,000 g or less.')}
                inputMode="decimal"
                value={value}
                onChange={setMacro(field)}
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
              {loading ? 'Saving…' : food ? 'Save' : servings > 1 ? `Add ${servings}` : 'Add'}
            </button>
          </div>
        </form>
        {recipes.length > 0 && (
          <>
            <h3 className="group-title">Recipes</h3>
            <div className="group">
              {recipes.map((r) => {
                const portion = serving(r);
                return (
                  <div className="row static" key={r.id ?? r.name}>
                    <span className="row-text">
                      {r.name}
                      <span className="row-sub">
                        A serving: <MacroLine foods={[portion]} className="" />
                      </span>
                    </span>
                    <button
                      className="ghost-btn"
                      type="button"
                      aria-label={`Add a serving of ${r.name}`}
                      disabled={loading}
                      onClick={() => add(servingsOf(portion, servings))}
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
                      {kcalFor(total(m.foods, 'kcal'))}
                      {m.foods.length > 1 &&
                        `${servings > 1 ? ',' : ''} in ${m.foods.length} foods`}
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
                  onClick={() => add(servingsOf(f, servings))}
                >
                  <span className="row-text">
                    {f.name}
                    <span className="row-sub">{kcalFor(f.kcal)}</span>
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
