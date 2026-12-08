import { addFoods, updateFood } from './api';
import ErrorMsg from './ErrorMsg';
import { MEALS, total } from './meals';
import { lowProteinHighFat, MEAL_IDEAS, swapsFor } from './swaps';
import useSubmit from './useSubmit';

const mealLabel = (meal) => MEALS.find(([m]) => m === meal)[1];
const grams = (n) => `${Math.round(n * 10) / 10}\u00a0g`;
// "120 kcal  11 g protein  2 g fat", spaced apart, for one food or a whole meal
const summary = (foods) => (
  <span className="macro-line">
    <span className="macro-kcal">{total(foods, 'kcal')}&nbsp;kcal</span>
    <span>{grams(total(foods, 'proteinG'))} protein</span>
    <span>{grams(total(foods, 'fatG'))} fat</span>
  </span>
);

// Better swaps, when the day has a food that's low in protein and high in fat (swaps.js): a
// like-for-like swap for it, which replaces that entry, and high-protein meals to log in one tap
export default function SwapsCard({ token, date, entries, onChanged }) {
  const { loading, message, run } = useSubmit();
  if (!entries.some(lowProteinHighFat)) return null;
  const swaps = swapsFor(entries);

  return (
    <section className="card" aria-labelledby="swaps-title">
      <h2 id="swaps-title" className="card-title">
        Better swaps
      </h2>
      <p className="row-sub">
        Some of this food is high in fat and low in protein. These give you more protein for the
        calories.
      </p>
      {swaps.length > 0 && (
        <ul className="list">
          {swaps.map(({ food, swap }) => (
            <li className="food-row" key={food.id}>
              <span className="row-text">
                {food.name} → {swap.name}
                <span className="row-sub">
                  {summary([food])} → {summary([swap])}
                </span>
              </span>
              <button
                className="ghost-btn"
                type="button"
                aria-label={`Swap ${food.name} for ${swap.name}`}
                disabled={loading}
                onClick={() =>
                  run(async () => {
                    await updateFood(token, food.id, { date, meal: food.meal, ...swap });
                    onChanged();
                  })
                }
              >
                Swap
              </button>
            </li>
          ))}
        </ul>
      )}
      <h3 className="group-title">High-protein meal ideas</h3>
      <ul className="list">
        {MEAL_IDEAS.map((idea) => (
          <li className="food-row" key={idea.name}>
            <span className="row-text">
              {idea.name}
              <span className="row-sub">{summary(idea.foods)}</span>
              <span className="row-sub">{idea.foods.map((f) => f.name).join(', ')}</span>
            </span>
            <button
              className="ghost-btn"
              type="button"
              disabled={loading}
              onClick={() =>
                run(async () => {
                  await addFoods(token, { date, meal: idea.meal, foods: idea.foods });
                  onChanged();
                })
              }
            >
              Add to {mealLabel(idea.meal).toLowerCase()}
            </button>
          </li>
        ))}
      </ul>
      <ErrorMsg>{message}</ErrorMsg>
    </section>
  );
}
