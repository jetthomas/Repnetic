import { Check } from './icons';
import { dayKey, streak, weekDays, workoutDays } from './week';

// This week as a row of discs, red with a tick on each day trained, and how many weeks in a row had
// a workout beside it. `dates` is when each workout started, every one the member has logged
export default function WeekCard({ dates }) {
  const trained = workoutDays(dates);
  const week = weekDays();
  const today = dayKey(new Date());
  const inARow = streak(trained);

  return (
    <section className="card week-card" aria-labelledby="week-title">
      <div className="week-head">
        <h2 id="week-title" className="section-title">
          Your week
        </h2>
        <p className={`streak${inARow ? ' on' : ''}`}>
          {inARow ? `${inARow} week streak` : 'No streak yet'}
        </p>
      </div>
      <ol className="week-days">
        {week.map((d) => {
          const key = dayKey(d);
          const done = trained.has(key);
          const isToday = key === today;
          return (
            <li
              key={key}
              className={
                [isToday && 'today', done && 'done'].filter(Boolean).join(' ') || undefined
              }
              aria-current={isToday ? 'date' : undefined}
            >
              <span className="week-name">
                {isToday ? 'Today' : d.toLocaleDateString(undefined, { weekday: 'short' })}
              </span>
              <span className="week-date">
                {done ? <Check size={16} /> : d.getDate()}
                {done && <span className="visually-hidden">{d.getDate()}</span>}
              </span>
              <span className="visually-hidden">{done ? 'trained' : 'no workout'}</span>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
