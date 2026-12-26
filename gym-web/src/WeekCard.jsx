import { Check } from './icons';
import { dayKey, streak, weekDays, workoutDays } from './week';
import { dateOf, t } from './text';

// The top of the dashboard: today's date, how many weeks in a row had a workout, and this week as a row
// of discs, red with a tick on each day trained. `dates` is when each workout started, every one the
// member has logged. `any`: they've logged a workout at some point, so no streak means it ended, not
// that none began
// dates undefined: History is still loading, so the days show unticked and the streak on grey.
// null: it couldn't load, so just the date
export default function WeekCard({ dates, any }) {
  const trained = workoutDays(dates ?? []);
  const week = weekDays();
  const now = new Date();
  const today = dayKey(now);
  const inARow = streak(trained);
  // The streak counts last week until this one is over, so say what keeps it going
  const atRisk = inARow > 0 && !week.some((d) => trained.has(dayKey(d)));

  return (
    <section aria-labelledby="week-title">
      <h2 id="week-title" className="visually-hidden">
        {t('weekCard.yourWeek')}
      </h2>
      <div className="week-head">
        <p className="row-sub">{dateOf(now, { weekday: 'long', day: 'numeric', month: 'long' })}</p>
        {dates !== null && (
          <p className={`row-sub streak${inARow ? ' on' : ''}`}>
            {!dates ? (
              <span className="skeleton-text" aria-hidden="true">
                {t('weekCard.noStreakYet')}
              </span>
            ) : inARow ? (
              t('weekCard.weekStreak', { weeks: inARow })
            ) : any ? (
              t('weekCard.startANewStreak')
            ) : (
              t('weekCard.noStreakYet')
            )}
          </p>
        )}
      </div>
      {atRisk && <p className="row-sub week-hint">{t('weekCard.trainThisWeekToKeep')}</p>}
      {dates !== null && (
        <ol className="week-days">
          {week.map((d) => {
            const key = dayKey(d);
            const done = trained.has(key);
            const isToday = key === today;
            const ahead = key > today; // YYYY-MM-DD, so later days sort later
            return (
              <li
                key={key}
                className={
                  [isToday && 'today', done && 'done', ahead && 'ahead']
                    .filter(Boolean)
                    .join(' ') || undefined
                }
                aria-current={isToday ? 'date' : undefined}
              >
                <span className="week-name">
                  {isToday ? t('weekCard.today') : dateOf(d, { weekday: 'short' })}
                </span>
                <span className="week-date">
                  {done ? <Check size={16} /> : d.getDate()}
                  {done && <span className="visually-hidden">{d.getDate()}</span>}
                </span>
                <span className="visually-hidden">
                  {done
                    ? t('weekCard.trained')
                    : ahead
                      ? t('weekCard.comingUp')
                      : t('weekCard.noWorkout')}
                </span>
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}
