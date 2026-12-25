import { Fragment, useState } from 'react';
import { addFood, deleteRecipe, getRecipes } from './api';
import ConfirmDialog from './ConfirmDialog';
import ErrorMsg from './ErrorMsg';
import Notice from './Notice';
import Field from './Field';
import MacroLine from './MacroLine';
import { MEALS, mealLabel } from './meals';
import { decimal, inBox, rangeCheck } from './numberInput';
import PlusLock from './PlusLock';
import Skeleton from './Skeleton';
import RecipeEditor from './RecipeEditor';
import { readyMadeShown, RECIPES, serving, showReadyMade } from './recipes';
import useLoad from './useLoad';
import useModal, { closeOnBackdrop } from './useModal';
import useSubmit from './useSubmit';
import { dayKey } from './week';
import { lower, t } from './text';
import rich from './rich';

const grams = (n) => `${Math.round(n)} g`;

// Recipes (Plus): the member's own and high-protein ready-made ones, each logged a serving at a time
// as one food. A ready-made one can be copied to change; the member's own can be changed or deleted
export default function RecipesScreen({ token, plus, onBack }) {
  const [open, setOpen] = useState(null); // the recipe whose sheet is showing
  // null = the lists; {} = a new recipe; one of the member's own to change; a ready-made one to copy
  const [editing, setEditing] = useState(null);
  const [deleting, setDeleting] = useState(null);
  const [notice, setNotice] = useState('');
  const [readyMade, setReadyMade] = useState(readyMadeShown); // the switch on High-protein recipes
  const removing = useSubmit();
  // None to load without Plus: the server would refuse
  const {
    data: mine,
    error,
    setData,
    reload,
  } = useLoad(() => (plus ? getRecipes(token) : null), [token, plus], 'recipes');

  // `from`: the recipe whose editor this came from; another opened since stays open. My recipes
  // empties until it loads again, so a tap can't open (and log) one as it was before the change
  function done(text, from) {
    setEditing((e) => (e === from ? null : e));
    setNotice(text);
    setData(undefined);
    reload();
  }

  // Gone at once, its editor with it; back in its place if the delete fails
  function remove() {
    const r = deleting;
    setDeleting(null);
    const at = mine?.findIndex((x) => x.id === r.id);
    removing.run(async () => {
      setData((list) => list?.filter((x) => x.id !== r.id));
      setEditing((e) => (e === r ? null : e));
      setNotice(t('recipesScreen.deleted', { name: r.name }));
      try {
        await deleteRecipe(token, r.id);
      } catch (err) {
        // Unless a reload since has put it back already
        setData((list) => (list?.some((x) => x.id === r.id) ? list : list?.toSpliced(at, 0, r)));
        setNotice('');
        throw err;
      }
      reload();
    });
  }

  if (editing) {
    return (
      <main className="admin-content">
        <div className="page-head">
          <h1 className="page-title">{t('recipesScreen.recipes')}</h1>
        </div>
        <RecipeEditor
          token={token}
          plus={plus}
          recipe={editing}
          onSaved={() =>
            done(
              editing.id != null
                ? t('recipesScreen.recipeSaved')
                : t('recipesScreen.savedToMyRecipes'),
              editing,
            )
          }
          onDelete={() => setDeleting(editing)}
          onCancel={() => setEditing(null)}
        />
        <ErrorMsg>{removing.message}</ErrorMsg>
        {deleting && (
          <ConfirmDialog
            title={t('recipesScreen.delete', { name: deleting.name })}
            body={t('recipesScreen.itGoesFromMyRecipes')}
            confirmLabel={t('recipesScreen.delete2')}
            danger
            onConfirm={remove}
            onCancel={() => setDeleting(null)}
          />
        )}
      </main>
    );
  }

  // A recipe in a list, which opens its sheet
  const row = (r) => {
    const one = serving(r);
    return (
      <button
        key={r.id ?? r.name}
        className="row"
        type="button"
        onClick={() => {
          setNotice('');
          setOpen(r);
        }}
      >
        <span className="row-text">
          {r.name}
          <span className="row-sub">
            {rich('recipesScreen.kcalAndProteinAServing', [<span className="macro-protein" />], {
              kcal: one.kcal,
              grams: grams(one.proteinG),
            })}
          </span>
        </span>
      </button>
    );
  };

  return (
    <main className="admin-content">
      <button className="ghost-btn back-btn" type="button" onClick={onBack}>
        {t('recipesScreen.backToCalories')}
      </button>
      <div className="page-head">
        <h1 className="page-title">{t('recipesScreen.recipes')}</h1>
      </div>
      <Notice>{notice}</Notice>
      <ErrorMsg>{removing.message}</ErrorMsg>
      {/* plus undefined: the profile is on its way, so the cards hold their places */}
      {plus !== false && (
        <section className="card hero" aria-labelledby="mine-title">
          <div className="section-head split-head">
            <div>
              <h2 id="mine-title" className="section-title">
                {t('recipesScreen.myRecipes')}
              </h2>
              <p className="row-sub explain">{t('recipesScreen.yourOwnOrAReady')}</p>
            </div>
            <button
              className="outline-btn"
              type="button"
              disabled={!plus}
              onClick={() => {
                setNotice('');
                setEditing({});
              }}
            >
              {t('recipesScreen.newRecipe')}
            </button>
          </div>
          <ErrorMsg>{error}</ErrorMsg>
          {mine === undefined && !error && (
            <p className="hint" aria-hidden="true">
              <span className="skeleton-text">{t('recipesScreen.noneYetMakeOneOr')}</span>
            </p>
          )}
          {mine?.length > 0 && <div className="group my-recipes">{mine.map(row)}</div>}
          {mine?.length === 0 && <p className="hint">{t('recipesScreen.noneYetMakeOneOr2')}</p>}
        </section>
      )}
      <section className="card" aria-labelledby="recipes-title">
        <div className="section-head split-head">
          <h2 id="recipes-title" className="section-title">
            {t('recipesScreen.highProteinRecipes')}
          </h2>
          {plus !== false && (
            <label className="switch-label">
              {t('recipesScreen.show')}
              <input
                type="checkbox"
                className="switch"
                role="switch"
                aria-label={t('recipesScreen.showTheHighProteinRecipes')}
                checked={readyMade}
                onChange={(e) => {
                  setReadyMade(e.target.checked);
                  showReadyMade(e.target.checked);
                }}
              />
            </label>
          )}
        </div>
        {plus === false && <PlusLock token={token} feature={t('recipesScreen.recipes')} />}
        {plus === undefined && <Skeleton lines={4} />}
        {plus && readyMade && (
          <>
            <p className="row-sub explain">{t('recipesScreen.eachGetsAtLeast30')}</p>
            {MEALS.map(([meal, label]) => (
              <Fragment key={meal}>
                <h3 className="group-title">{label}</h3>
                <div className="group">{RECIPES.filter((r) => r.meal === meal).map(row)}</div>
              </Fragment>
            ))}
          </>
        )}
        {plus && !readyMade && (
          <p className="row-sub explain">{t('recipesScreen.hiddenHereAndInAdd')}</p>
        )}
      </section>
      {open && (
        <RecipeSheet
          token={token}
          recipe={open}
          onLogged={(text) => {
            setOpen((o) => (o === open ? null : o)); // another sheet opened since stays open
            setNotice(text);
          }}
          onEdit={() => {
            setOpen(null);
            setEditing(open);
          }}
          onClose={() => setOpen(null)}
        />
      )}
    </main>
  );
}

// One recipe: what goes in, how to make it, and a form that logs servings of it to today. Edit opens
// the member's own in the editor; a ready-made one goes there as a copy
function RecipeSheet({ token, recipe, onLogged, onEdit, onClose }) {
  const ref = useModal();
  const { loading, message, run } = useSubmit();
  // A ready-made one's own meal; the member's own have none, so the first, as the list shows
  const [meal, setMeal] = useState(recipe.meal ?? MEALS[0][0]);
  const [eaten, setEaten] = useState('1');
  const one = serving(recipe);
  // A step a line; the member's own may have none
  const steps = (recipe.method ?? '').split('\n').filter((step) => step.trim());

  // Blank, out of range, or more than the API takes as one food: 10,000 kcal, 2,000 g of a macro
  function eatenCheck() {
    if (eaten === '') return { error: t('recipesScreen.enterTheServingsEaten') };
    const range = rangeCheck(eaten, 0.1, 20, t('recipesScreen.servingsEatenMustBe0'));
    const f = serving(recipe, Number(eaten));
    if (range.error || (f.kcal <= 10_000 && [f.proteinG, f.carbsG, f.fatG].every((g) => g <= 2000)))
      return range;
    return { error: t('recipesScreen.thatsOver10000Kcal'), wait: false };
  }

  function log(event) {
    event.preventDefault();
    const food = serving(recipe, Number(eaten));
    run(async () => {
      await addFood(token, { date: dayKey(new Date()), meal, ...food });
      onLogged(
        t('recipesScreen.loggedToToday', {
          name: food.name,
          meal: lower(mealLabel(meal)),
        }),
      );
    });
  }

  return (
    <dialog
      ref={ref}
      className="sheet picker recipe-sheet"
      aria-labelledby="recipe-title"
      // Tapping outside closes it, like the plates sheet: nothing typed is lost but a number
      closedby="any"
      onCancel={onClose}
      onClick={closeOnBackdrop(onClose)}
    >
      <form onSubmit={log}>
        <h2 id="recipe-title">{recipe.name}</h2>
        <p>
          {t('recipesScreen.makesServingsAServing', { n: recipe.servings })}{' '}
          <MacroLine foods={[one]} className="" />
        </p>
        <h3 className="group-title">{t('recipesScreen.ingredients')}</h3>
        <ul>
          {recipe.foods.map((f, i) => (
            <li key={i}>{f.name}</li>
          ))}
        </ul>
        {steps.length > 0 && (
          <>
            <h3 className="group-title">{t('recipesScreen.method')}</h3>
            <ol>
              {steps.map((step, i) => (
                <li key={i}>{step}</li>
              ))}
            </ol>
          </>
        )}
        <div className="field">
          <label htmlFor="recipe-meal">{t('recipesScreen.meal')}</label>
          <select
            id="recipe-meal"
            className="role-select"
            value={meal}
            onChange={(e) => setMeal(e.target.value)}
          >
            {MEALS.map(([m, label]) => (
              <option key={m} value={m}>
                {label}
              </option>
            ))}
          </select>
        </div>
        <Field
          id="recipe-eaten"
          label={t('recipesScreen.servingsEaten')}
          {...eatenCheck()}
          required
          inputMode="decimal"
          value={inBox(eaten)}
          // Up to 2 places, so the food's name ("… (1.25 servings)") stays inside the API's 100
          onChange={decimal((v) => /^\d*\.?\d{0,2}$/.test(v) && setEaten(v))}
        />
        <ErrorMsg>{message}</ErrorMsg>
        <div className="sheet-actions">
          <button className="pill-btn" type="button" onClick={onEdit}>
            {recipe.id != null ? t('recipesScreen.edit') : t('recipesScreen.copyAndEdit')}
          </button>
          <button className="pill-btn" type="button" onClick={onClose}>
            {t('recipesScreen.close')}
          </button>
          <button className="pill-btn filled" type="submit" disabled={loading}>
            {loading ? t('recipesScreen.logging') : t('recipesScreen.logToToday')}
          </button>
        </div>
      </form>
    </dialog>
  );
}
