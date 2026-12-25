import { useState } from 'react';
import { Plus } from './icons';
import MacroLine from './MacroLine';
import { MACROS, total } from './meals';
import { MenuSheet } from './MoreMenu';
import { roundToTenth } from './utils';
import { LOCALE, num, t } from './text';

// One meal of the day: its name and calories with a + to add to it, then a row for each food. Tapping
// the meal or a food opens its macros, over what can be done with it. The Calories page's, and offline
// mode's (OfflineCalories.jsx).
// foods undefined: still loading. busy: something is being saved for the meal. actions and foodActions(food)
// are MenuSheet's; `children` go under the foods
export default function Meal({ label, foods, busy, actions = [], foodActions, onAdd, children }) {
  const [open, setOpen] = useState(null); // a food, 'meal', or null
  const kcal = foods && t('meal.kcal', { total: total(foods, 'kcal').toLocaleString(LOCALE) });
  const isMeal = open === 'meal';

  return (
    <section className="meal" aria-label={label}>
      <div className="meal-head">
        <div className="meal-name">
          <h2 className="meal-title">
            {foods?.length > 0 ? (
              <button type="button" aria-haspopup="dialog" onClick={() => setOpen('meal')}>
                {label}
              </button>
            ) : (
              label
            )}
          </h2>
          <p className="row-sub">
            {busy
              ? t('meal.saving')
              : (kcal ?? <span className="skeleton-text">{t('meal.n000Kcal')}</span>)}
          </p>
        </div>
        <button
          className="outline-btn icon"
          type="button"
          aria-label={t('meal.addFoodTo', { label })}
          onClick={onAdd}
        >
          <Plus size={20} />
        </button>
      </div>
      {foods?.length > 0 && (
        <ul className="meal-foods">
          {foods.map((f) => (
            <li key={f.id ?? f.clientId}>
              <button type="button" aria-haspopup="dialog" onClick={() => setOpen(f)}>
                <span>
                  {f.name}
                  <MacroLine foods={[f]} />
                </span>
                <span className="meal-kcal">
                  {f.kcal.toLocaleString(LOCALE)}
                  <span className="visually-hidden"> {t('meal.kcal2')}</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {children}
      {open && (
        <MenuSheet
          name={isMeal ? label : open.name}
          actions={isMeal ? [...actions, [t('meal.addFood'), onAdd]] : (foodActions?.(open) ?? [])}
          onClose={() => setOpen(null)}
        >
          <MacroFacts foods={isMeal ? foods : [open]} />
        </MenuSheet>
      )}
    </section>
  );
}

// Calories, protein, carbs and fat side by side, the macros in their colours
function MacroFacts({ foods }) {
  return (
    <dl className="macro-facts">
      <div>
        <dt>{t('meal.kcal2')}</dt>
        <dd>{total(foods, 'kcal').toLocaleString(LOCALE)}</dd>
      </div>
      {MACROS.map(([label, field]) => (
        <div key={field}>
          <dt>{label}</dt>
          <dd>{num(roundToTenth(total(foods, field)))} g</dd>
        </div>
      ))}
    </dl>
  );
}
