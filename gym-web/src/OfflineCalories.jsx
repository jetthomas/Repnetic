import { useEffect, useState } from 'react';
import FoodSheet from './FoodSheet';
import MacroLine from './MacroLine';
import { MEALS } from './meals';
import { useWaitingFoods } from './outbox';
import { dateText, dayKey } from './week';

// The Calories tab in offline mode (no signal, no token): today's meals with only the foods logged
// since, which wait on this phone and upload once signed in again. The day's other foods and the
// target come from the server, so they show once back online.
// online: signed in again, so onOnline opens the whole page, but not over a food half typed
export default function OfflineCalories({ online, onOnline }) {
  const [addingTo, setAddingTo] = useState(null); // the meal the food sheet is open for
  useEffect(() => {
    if (online && !addingTo) onOnline();
  }, [online, addingTo, onOnline]);
  const date = dayKey(new Date());
  const foods = useWaitingFoods(null).filter((f) => f.date === date);

  return (
    <main className="admin-content calories">
      <div className="page-head">
        <div>
          <p className="eyebrow">
            {dateText(`${date}T12:00:00`, { weekday: 'short', day: 'numeric', month: 'short' })}
          </p>
          <h1 className="page-title">Today</h1>
        </div>
      </div>
      <p className="hint" role="status">
        No signal. Foods you add are saved on this phone and will upload when you&apos;re back
        online.
      </p>

      {MEALS.map(([meal, label]) => {
        const logged = foods.filter((f) => f.meal === meal);
        return (
          <section className="card" key={meal} aria-label={label}>
            <div className="food-row meal-head">
              <span className="row-text">
                <h2 className="card-title">{label}</h2>
                <MacroLine foods={logged} />
              </span>
            </div>
            {logged.length > 0 && (
              <ul className="list">
                {logged.map((f) => (
                  <li className="food-row" key={f.clientId}>
                    <span className="row-text">
                      {f.name}
                      <MacroLine foods={[f]} />
                    </span>
                  </li>
                ))}
              </ul>
            )}
            <div className="meal-actions">
              <button className="outline-btn" type="button" onClick={() => setAddingTo(meal)}>
                + Add food
              </button>
            </div>
          </section>
        );
      })}

      {addingTo && (
        <FoodSheet
          date={date}
          meal={addingTo}
          onAdded={() => setAddingTo(null)}
          onClose={() => setAddingTo(null)}
        />
      )}
    </main>
  );
}
