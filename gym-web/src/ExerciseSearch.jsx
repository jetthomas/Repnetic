import { MUSCLES, equipmentName, muscleName } from './muscles';
import { t } from './text';

// The search box and muscle filter over the exercise library, for the workout's picker and the
// admin screen. Two elements, so each screen lays them out in its own row
export function ExerciseSearch({ q, muscle, onSearch, onMuscle }) {
  return (
    <>
      <input
        className="admin-search"
        type="search"
        enterKeyHint="search"
        autoCorrect="off"
        placeholder={t('exerciseSearch.searchExercises')}
        aria-label={t('exerciseSearch.searchExercises')}
        value={q}
        onChange={(e) => onSearch(e.target.value)}
      />
      <select
        className="role-select status-filter"
        aria-label={t('exerciseSearch.muscle')}
        value={muscle}
        onChange={(e) => onMuscle(e.target.value)}
      >
        <option value="">{t('exerciseSearch.allMuscles')}</option>
        {MUSCLES.map((m) => (
          <option key={m} value={m}>
            {muscleName(m)}
          </option>
        ))}
      </select>
    </>
  );
}

// The library's exercises whose name holds `q` and that work `muscle`, one button each.
// Searched here, not on the server, so typing makes no requests and works with no signal.
// Only the first `shown` are drawn, so a long list stays quick. With `onHowTo(exercise, button)`, one
// that has steps gets a How to button
export function ExerciseRows({ library, q, muscle, shown, onPick, onHowTo }) {
  const words = q.trim().toLowerCase();
  const matches = library.filter(
    (e) =>
      e.name.toLowerCase().includes(words) &&
      (!muscle || [...e.primaryMuscles, ...e.secondaryMuscles].includes(muscle)),
  );
  // Closest first: the exact name, then names starting with the search; the sort keeps A–Z within each
  const rank = (e) => {
    const name = e.name.toLowerCase();
    return name === words ? 0 : name.startsWith(words) ? 1 : 2;
  };
  matches.sort((a, b) => rank(a) - rank(b));
  if (matches.length === 0) return <p className="msg">{t('exerciseSearch.noMatches')}</p>;
  return (
    <>
      <div className="group exercise-list">
        {matches.slice(0, shown).map((e) => (
          <div className="exercise-pick" key={e.id}>
            <button className="row" type="button" onClick={() => onPick(e)}>
              <span className="row-text">
                {e.name}
                <span className="row-sub">
                  {[e.primaryMuscles.map(muscleName).join(', '), equipmentName(e.equipment)]
                    .filter(Boolean)
                    .join(' · ')}
                </span>
              </span>
            </button>
            {onHowTo && e.howTo && (
              <button
                className="ghost-btn"
                type="button"
                aria-label={t('exerciseSearch.howToDo', { name: e.name })}
                onClick={(ev) => onHowTo(e, ev.currentTarget)}
              >
                {t('exerciseSearch.howTo')}
              </button>
            )}
          </div>
        ))}
      </div>
      {matches.length > shown && (
        <p className="hint">
          {t('exerciseSearch.showingOfSearchOrPick', { number: shown, count: matches.length })}
        </p>
      )}
    </>
  );
}
