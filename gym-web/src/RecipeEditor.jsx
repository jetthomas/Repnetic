import { useState } from 'react';
import { createRecipe, updateRecipe } from './api';
import ErrorMsg from './ErrorMsg';
import Field from './Field';
import FoodSheet from './FoodSheet';
import MacroLine from './MacroLine';
import { digits, rangeCheck } from './numberInput';
import { serving } from './recipes';
import useSubmit from './useSubmit';
import { t } from './text';

// Makes a recipe, or changes `recipe`: one of the member's own (it has an id), or a ready-made one
// copied to change (it hasn't). A name, the servings it makes, its ingredients, picked through the
// Add food sheet, and the method
export default function RecipeEditor({ token, plus, recipe, onSaved, onDelete, onCancel }) {
  const mine = recipe?.id != null;
  const [name, setName] = useState(recipe?.name ?? '');
  const [servings, setServings] = useState(String(recipe?.servings ?? 1));
  const [method, setMethod] = useState(recipe?.method ?? '');
  const [foods, setFoods] = useState(recipe?.foods ?? []);
  const [picking, setPicking] = useState(false);
  const { loading, message, run } = useSubmit();
  const one = serving({ name, servings: Number(servings) || 1, foods });

  function handleSubmit(event) {
    event.preventDefault();
    run(async () => {
      if (foods.length === 0) throw new Error(t('recipeEditor.addAtLeastOneIngredient'));
      const body = { name, servings: Number(servings), method, foods };
      if (mine) await updateRecipe(token, recipe.id, body);
      else await createRecipe(token, body);
      onSaved();
    });
  }

  return (
    <section className="card" aria-labelledby="recipe-edit-title">
      <form onSubmit={handleSubmit}>
        <h2 id="recipe-edit-title" className="section-title">
          {mine ? t('recipeEditor.editRecipe') : t('recipeEditor.newRecipe')}
        </h2>
        <Field
          id="recipe-name"
          className="field recipe-name"
          label={t('recipeEditor.name')}
          error={name.trim() ? '' : t('recipeEditor.enterANameForThe')}
          required
          // 80, so a logged serving's " (1.5 servings)" still fits a food's 100
          maxLength={80}
          placeholder={t('recipeEditor.chickenPasta')}
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        <Field
          id="recipe-servings"
          label={t('recipeEditor.servingsItMakes')}
          {...(servings === ''
            ? { error: t('recipeEditor.enterHowManyServingsIt') }
            : rangeCheck(servings, 1, 50, t('recipeEditor.servingsMustBe1To')))}
          required
          inputMode="numeric"
          value={servings}
          onChange={digits(setServings)}
        />
        <h3 className="group-title">{t('recipeEditor.ingredients')}</h3>
        {foods.length > 0 && (
          <ul className="list">
            {foods.map((f, i) => (
              // The same food can be in twice, so rows are keyed by position
              <li className="food-row" key={i}>
                <span className="row-text">
                  {f.name}
                  <MacroLine foods={[f]} />
                </span>
                <button
                  className="ghost-btn danger"
                  type="button"
                  aria-label={t('recipeEditor.remove2', { name: f.name })}
                  onClick={() => setFoods(foods.filter((_, k) => k !== i))}
                >
                  {t('recipeEditor.remove')}
                </button>
              </li>
            ))}
          </ul>
        )}
        <button className="add-btn" type="button" onClick={() => setPicking(true)}>
          {t('recipeEditor.addIngredient')}
        </button>
        {foods.length > 0 && (
          <p className="row-sub">
            {t('recipeEditor.aServing')} <MacroLine foods={[one]} className="" />
          </p>
        )}
        <div className="field recipe-method">
          <label htmlFor="recipe-method">{t('recipeEditor.method')}</label>
          <textarea
            id="recipe-method"
            rows={6}
            maxLength={2000}
            placeholder={t('recipeEditor.aStepALine')}
            value={method}
            onChange={(e) => setMethod(e.target.value)}
          />
        </div>
        <ErrorMsg>{message}</ErrorMsg>
        <button className="login-btn" type="submit" disabled={loading}>
          {loading
            ? t('recipeEditor.saving')
            : mine
              ? t('recipeEditor.saveChanges')
              : t('recipeEditor.saveRecipe')}
        </button>
        {mine && (
          <button className="link-btn danger" type="button" onClick={onDelete} disabled={loading}>
            {t('recipeEditor.deleteRecipe')}
          </button>
        )}
        <button className="link-btn" type="button" onClick={onCancel} disabled={loading}>
          {t('recipeEditor.cancel')}
        </button>
      </form>
      {picking && (
        <FoodSheet
          token={token}
          plus={plus}
          onPick={(picked) => {
            setFoods([...foods, ...picked]);
            setPicking(false);
          }}
          onClose={() => setPicking(false)}
        />
      )}
    </section>
  );
}
