import { useEffect, useState } from 'react';
import FoodSheet from './FoodSheet';
import Meal from './Meal';
import { MEALS } from './meals';
import { useWaitingFoods } from './outbox';
import useToday from './useToday';
import { dateText } from './week';

// The Calories tab in offline mode (no signal, no token): today's meals with only the foods logged
// since, which wait on this phone and upload once signed in again. The day's other foods and the
// target come from the server, so they show once back online.
// online: signed in again, so onOnline opens the whole page, but not over a food half typed
export default function OfflineCalories({ online, onOnline }) {
  const [addingTo, setAddingTo] = useState(null); // the meal the food sheet is open for
  useEffect(() => {
    if (online && !addingTo) onOnline();
  }, [online, addingTo, onOnline]);
  const date = useToday();
  const foods = useWaitingFoods(null).filter((f) => f.date === date);

  return (
    <main className="admin-content calories day">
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

      <div className="day-list">
        {MEALS.map(([meal, label]) => (
          <Meal
            key={meal}
            label={label}
            foods={foods.filter((f) => f.meal === meal)}
            onAdd={() => setAddingTo(meal)}
          />
        ))}
      </div>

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
