import { useState } from 'react';
import { createRecipe, updateRecipe } from './api';
import ErrorMsg from './ErrorMsg';
import Field from './Field';
import FoodSheet from './FoodSheet';
import { digits, rangeCheck } from './numberInput';
import { serving } from './recipes';
import useSubmit from './useSubmit';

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
      if (foods.length === 0) throw new Error('Add at least one ingredient.');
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
          {mine ? 'Edit recipe' : 'New recipe'}
        </h2>
        <Field
          id="recipe-name"
          className="field recipe-name"
          label="Name"
          error={name.trim() ? '' : 'Enter a name for the recipe.'}
          required
          // 80, so a logged serving's " (1.5 servings)" still fits a food's 100
          maxLength={80}
          placeholder="Chicken pasta"
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        <Field
          id="recipe-servings"
          label="Servings it makes"
          {...(servings === ''
            ? { error: 'Enter how many servings it makes.' }
            : rangeCheck(servings, 1, 50, 'Servings must be 1 to 50.'))}
          required
          inputMode="numeric"
          value={servings}
          onChange={digits(setServings)}
        />
        <h3 className="group-title">Ingredients</h3>
        {foods.length > 0 && (
          <ul className="list">
            {foods.map((f, i) => (
              // The same food can be in twice, so rows are keyed by position
              <li className="food-row" key={i}>
                <span className="row-text">
                  {f.name}
                  <span className="row-sub">
                    {f.kcal} kcal · {Math.round(f.proteinG)} g protein
                  </span>
                </span>
                <button
                  className="ghost-btn danger"
                  type="button"
                  aria-label={`Remove ${f.name}`}
                  onClick={() => setFoods(foods.filter((_, k) => k !== i))}
                >
                  Remove
                </button>
              </li>
            ))}
          </ul>
        )}
        <button className="add-btn" type="button" onClick={() => setPicking(true)}>
          + Add ingredient
        </button>
        {foods.length > 0 && (
          <p className="row-sub">
            A serving: {one.kcal} kcal · {Math.round(one.proteinG)} g protein ·{' '}
            {Math.round(one.carbsG)} g carbs · {Math.round(one.fatG)} g fat
          </p>
        )}
        <div className="field recipe-method">
          <label htmlFor="recipe-method">Method</label>
          <textarea
            id="recipe-method"
            rows={6}
            maxLength={2000}
            placeholder="A step a line"
            value={method}
            onChange={(e) => setMethod(e.target.value)}
          />
        </div>
        <ErrorMsg>{message}</ErrorMsg>
        <button className="login-btn" type="submit" disabled={loading}>
          {loading ? 'Saving…' : mine ? 'Save changes' : 'Save recipe'}
        </button>
        {mine && (
          <button className="link-btn danger" type="button" onClick={onDelete} disabled={loading}>
            Delete recipe
          </button>
        )}
        <button className="link-btn" type="button" onClick={onCancel} disabled={loading}>
          Cancel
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
