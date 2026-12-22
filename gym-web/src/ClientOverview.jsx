import { useState } from 'react';
import { getClientFood, getClientTargets, getClientWeights, getClientWorkouts } from './api';
import { KcalRings } from './CaloriesCard';
import ErrorMsg from './ErrorMsg';
import lastWeek from './lastWeek';
import { MEALS, total } from './meals';
import Skeleton from './Skeleton';
import targets from './targets';
import { weightUnit } from './units';
import useLoad from './useLoad';
import useSubmit from './useSubmit';
import useToday from './useToday';
import { addDays, atNoon, duration, shortDate } from './week';
import { WeightChange } from './WeightCard';

// What a client logged, for their PT to look at: workouts, food by day and weigh-ins
export default function ClientOverview({ token, id, ask, first, onOpen }) {
  return (
    <div className="client-over">
      <Workouts token={token} id={id} ask={ask} first={first} onOpen={onOpen} />
      <div className="dash">
        <Food token={token} id={id} ask={ask} />
        <Weight token={token} id={id} ask={ask} />
      </div>
    </div>
  );
}

function Workouts({ token, id, ask, first, onOpen }) {
  const [all, setAll] = useState(false); // every workout loaded, not just the latest 3
  const older = useSubmit();
  // A page of 200 at a time, newest first; more: there may be older ones
  const { data, error, setData } = useLoad(
    () => ask(getClientWorkouts(token, id)).then((list) => ({ list, more: list.length === 200 })),
    [token, id, ask],
    `client-${id}-workouts`,
  );
  const list = data?.list;
  const week = list && lastWeek(list);

  const showOlder = () =>
    older.run(async () => {
      const page = await ask(getClientWorkouts(token, id, list.length));
      // Merged by id: a workout saved meanwhile shifts the pages, which would repeat one
      setData((d) => ({
        list: [...d.list, ...page.filter((p) => !d.list.some((w) => w.id === p.id))],
        more: page.length === 200,
      }));
    });

  return (
    <section className="card hero" aria-labelledby="client-workouts">
      <h2 id="client-workouts" className="section-title">
        Workouts
      </h2>
      <ErrorMsg>{older.message || error}</ErrorMsg>
      {!list && !error && <Skeleton lines={6} />}
      {list?.length === 0 && (
        <p className="row-sub client-empty">{first} hasn’t logged a workout yet.</p>
      )}
      {list?.length > 0 && (
        <>
          <p className="row-sub">Last 7 days</p>
          <dl className="stat-grid stat-row">
            {[
              ['Workouts', week.workouts],
              ['Sets', week.sets],
              ['Time', week.durationSec ? duration(week.durationSec) : '–'],
            ].map(([label, value]) => (
              <div key={label} className="stat">
                <dt>{label}</dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>
          <div className="list" id="client-workout-list">
            {list.slice(0, all ? undefined : 3).map((w) => (
              <button className="row" type="button" key={w.id} onClick={() => onOpen(w.id)}>
                <span className="row-text">
                  {w.name}
                  <span className="row-sub">{shortDate(w.date)}</span>
                </span>
                <span className="row-end">
                  {w.sets} {w.sets === 1 ? 'set' : 'sets'}
                  {w.durationSec ? ` in ${duration(w.durationSec)}` : ''}
                </span>
              </button>
            ))}
          </div>
          {list.length > 3 && (
            <div className="card-actions">
              {all && data.more && (
                <button
                  className="outline-btn"
                  type="button"
                  disabled={older.loading}
                  onClick={showOlder}
                >
                  Show older workouts
                </button>
              )}
              <button
                className="outline-btn"
                type="button"
                aria-expanded={all}
                aria-controls="client-workout-list"
                onClick={() => setAll(!all)}
              >
                {all ? 'Show fewer' : 'Show all workouts'}
              </button>
            </div>
          )}
        </>
      )}
    </section>
  );
}

function Food({ token, id, ask }) {
  const today = useToday();
  const [picked, setPicked] = useState(null); // null = today, whatever day that becomes
  const date = picked ?? today;
  const [open, setOpen] = useState(false); // the foods themselves are showing
  const { data, error } = useLoad(
    () => ask(getClientFood(token, id, date)).then((entries) => ({ date, entries })),
    [token, id, ask, date],
    `client-${id}-food-${date}`,
  );
  const goal = useLoad(
    () => ask(getClientTargets(token, id)),
    [token, id, ask],
    `client-${id}-targets`,
  );
  // Another day's food stays in `data` until this one's arrives
  const entries = data?.date === date ? data.entries : undefined;
  const failed = error || goal.error;

  return (
    <section className="card" aria-labelledby="client-food">
      <div className="section-head split-head">
        <div>
          <h2 id="client-food" className="section-title">
            Food
          </h2>
          <p className="row-sub">{date === today ? 'Today' : shortDate(atNoon(date))}</p>
        </div>
        <div className="head-actions">
          <button
            className="outline-btn step"
            type="button"
            aria-label="Previous day"
            onClick={() => setPicked(addDays(date, -1))}
          >
            Prev
          </button>
          <button
            className="outline-btn step"
            type="button"
            aria-label="Next day"
            disabled={date === today}
            onClick={() => setPicked(addDays(date, 1) === today ? null : addDays(date, 1))}
          >
            Next
          </button>
        </div>
      </div>
      <ErrorMsg>{failed}</ErrorMsg>
      {!failed && (!entries || goal.data === undefined) && <Skeleton lines={5} />}
      {entries?.length === 0 && <p className="row-sub client-empty">Nothing logged on this day.</p>}
      {entries?.length > 0 && goal.data !== undefined && (
        <>
          {/* No target when it's an estimate from the client's own answers: those are private */}
          <KcalRings entries={entries} target={goal.data && targets(goal.data)} />
          <button
            className="outline-btn wide"
            type="button"
            aria-expanded={open}
            aria-controls="client-meals"
            onClick={() => setOpen(!open)}
          >
            {open ? 'Hide what they ate' : 'Show what they ate'}
          </button>
          <div id="client-meals" className="client-meals" hidden={!open}>
            {MEALS.map(([meal, label]) => {
              const foods = entries.filter((e) => e.meal === meal);
              return (
                foods.length > 0 && (
                  <section className="meal" key={meal}>
                    <h3 className="meal-title">{label}</h3>
                    <p className="row-sub">{total(foods, 'kcal').toLocaleString()} kcal</p>
                    <ul className="meal-foods">
                      {foods.map((f) => (
                        <li key={f.id}>
                          <span>{f.name}</span>
                          <span className="meal-kcal">{f.kcal.toLocaleString()}</span>
                        </li>
                      ))}
                    </ul>
                  </section>
                )
              );
            })}
          </div>
        </>
      )}
    </section>
  );
}

function Weight({ token, id, ask }) {
  const { data: weights, error } = useLoad(
    () => ask(getClientWeights(token, id)),
    [token, id, ask],
    `client-${id}-weights`,
  );
  return (
    <section className="card" aria-labelledby="client-weight">
      <h2 id="client-weight" className="section-title">
        Weight
      </h2>
      <ErrorMsg>{error}</ErrorMsg>
      {!weights && !error && <Skeleton lines={5} />}
      {weights?.length < 2 && (
        <p className="row-sub client-empty">Needs two weigh-ins to show a trend.</p>
      )}
      {weights?.length >= 2 && <WeightChange weights={weights} unit={weightUnit()} />}
    </section>
  );
}
