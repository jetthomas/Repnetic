import { addFoods, updateFood } from './api';
import ErrorMsg from './ErrorMsg';
import { mealLabel, total } from './meals';
import { lowProteinHighFat, MEAL_IDEAS, swapsFor } from './swaps';
import useSubmit from './useSubmit';
import { roundToTenth } from './utils';
import { lower, t } from './text';
import rich from './rich';
// "120 kcal  11 g protein  2 g fat", spaced apart, for one food or a whole meal
const summary = (foods) => (
  <span className="macro-line">
    <span className="macro-kcal">{t('swapsCard.kcal', { total: total(foods, 'kcal') })}</span>
    <span>{t('swapsCard.gProtein', { grams: roundToTenth(total(foods, 'proteinG')) })}</span>
    <span>{t('swapsCard.gFat', { grams: roundToTenth(total(foods, 'fatG')) })}</span>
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
        {t('swapsCard.betterSwaps')}
      </h2>
      <p className="row-sub">{t('swapsCard.someOfThisFoodIs')}</p>
      {swaps.length > 0 && (
        <ul className="list">
          {swaps.map(({ food, swap }) => (
            <li className="food-row" key={food.id}>
              <span className="row-text">
                {rich(
                  'swapsCard.toFromTo',
                  [<span className="row-sub" />, <span className="row-sub" />],
                  {
                    name: food.name,
                    name2: swap.name,
                    summary: summary([food]),
                    summary2: summary([swap]),
                  },
                )}
              </span>
              <button
                className="ghost-btn"
                type="button"
                aria-label={t('swapsCard.swapFor', { name: food.name, name2: swap.name })}
                disabled={loading}
                onClick={() =>
                  run(async () => {
                    await updateFood(token, food.id, { date, meal: food.meal, ...swap });
                    onChanged();
                  })
                }
              >
                {t('swapsCard.swap')}
              </button>
            </li>
          ))}
        </ul>
      )}
      <h3 className="group-title">{t('swapsCard.highProteinMealIdeas')}</h3>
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
              {t('swapsCard.addTo', { meal: lower(mealLabel(idea.meal)) })}
            </button>
          </li>
        ))}
      </ul>
      <ErrorMsg>{message}</ErrorMsg>
    </section>
  );
}
