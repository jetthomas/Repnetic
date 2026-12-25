import { useEffect, useRef } from 'react';
import { getReminders, putReminders } from './api';
import ErrorMsg from './ErrorMsg';
import { turnOffReminders, turnOnPush } from './push';
import { SelectRow, SwitchRow } from './SettingRows';
import useLoad from './useLoad';
import useSubmit from './useSubmit';
import { dateOf, LOCALE, t } from './text';

const DAYS = Array.from({ length: 7 }, (_, i) => new Date(2026, 0, 5 + i));
// 5 in the morning to 10 at night
const HOURS = Array.from({ length: 18 }, (_, i) => [
  i + 5,
  new Date(2026, 0, 1, i + 5).toLocaleTimeString(LOCALE, { hour: 'numeric', minute: '2-digit' }),
]);

// Account, App: when to be reminded to train and to weigh in, sent as phone notifications
// (reminders.rs). Both start off. push: this browser's pushState, and `off` what to say where it can't
// have them; onPush is told when the browser's question was answered
export default function Reminders({ token, unit, push, off, onPush }) {
  const { data, setData } = useLoad(() => getReminders(token), [token], 'reminders');
  const { message, run } = useSubmit();
  const next = useRef(null); // the newest change not saved yet: days can be tapped faster than they save
  const turnedOn = useRef(false); // one was turned on since this phone was last signed up for them
  const savedUnit = useRef(unit);

  // Shown at once, and as last saved if it fails. `on`: one was just turned on, which the browser
  // may have to ask about
  function change(now, on = false) {
    let saved = data;
    const undo = () => {
      next.current = null;
      turnedOn.current = false;
      setData(saved);
    };
    setData(now);
    next.current = now;
    turnedOn.current ||= on;
    run(async () => {
      try {
        while (next.current) {
          // In here, not before: one turned off and on again while it saves has just lost its sign-up
          if (turnedOn.current) {
            turnedOn.current = false;
            onPush(await turnOnPush(token, true));
            if (Notification.permission !== 'granted') return undo();
          }
          const saving = next.current;
          next.current = null;
          await putReminders(token, {
            ...saving,
            zone: Intl.DateTimeFormat().resolvedOptions().timeZone,
            lb: unit === 'lb',
          });
          saved = saving;
          if (!saving.train && !saving.weigh) await turnOffReminders(token);
        }
      } catch (err) {
        undo();
        throw err;
      }
    });
  }

  // The weigh-in one says the last weight, in the unit the phone shows
  useEffect(() => {
    if (unit === savedUnit.current) return;
    savedUnit.current = unit;
    if (data?.weigh) change(data);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- when the unit changes only
  }, [unit]);

  if (!data) return null; // loading, or an API from before them
  const { train, weigh } = data;
  const cant = push === 'blocked' || push === 'install';

  // No days left is the same as off
  function flipDay(day) {
    const days = [...'1234567']
      .filter((d) => (d === day ? !train.days.includes(d) : train.days.includes(d)))
      .join('');
    change({ ...data, train: days ? { ...train, days } : null });
  }

  return (
    <>
      <SwitchRow
        id="remind-train"
        label={t('reminders.remindMeToTrain')}
        sub={cant ? off : t('reminders.notOnDaysYouveAlready')}
        checked={!!train}
        // Said once, for both. One turned on before can always be turned off
        disabled={cant && !train}
        onChange={(on) => change({ ...data, train: on ? { days: '135', hour: 18 } : null }, on)}
      />
      {train && (
        <div className="remind row-panel">
          <div className="day-picks" role="group" aria-label={t('reminders.daysToBeRemindedTo')}>
            {DAYS.map((date, i) => {
              const day = String(i + 1);
              return (
                <button
                  key={day}
                  type="button"
                  aria-pressed={train.days.includes(day)}
                  aria-label={dateOf(date, { weekday: 'long' })}
                  onClick={() => flipDay(day)}
                >
                  <span>{dateOf(date, { weekday: 'narrow' })}</span>
                </button>
              );
            })}
          </div>
          <SelectRow
            id="remind-train-at"
            label={t('reminders.time')}
            spoken={t('reminders.timeToBeRemindedTo')}
            value={train.hour}
            options={HOURS}
            onChange={(hour) => change({ ...data, train: { ...train, hour: Number(hour) } })}
          />
        </div>
      )}
      <SwitchRow
        id="remind-weigh"
        label={t('reminders.remindMeToWeighIn')}
        sub={t('reminders.everyDayUnlessYouAlready')}
        checked={!!weigh}
        disabled={cant && !weigh}
        onChange={(on) => change({ ...data, weigh: on ? { hour: 7 } : null }, on)}
      />
      {weigh && (
        <div className="remind row-panel">
          <SelectRow
            id="remind-weigh-at"
            label={t('reminders.time')}
            spoken={t('reminders.timeToBeRemindedTo2')}
            value={weigh.hour}
            options={HOURS}
            onChange={(hour) => change({ ...data, weigh: { hour: Number(hour) } })}
          />
        </div>
      )}
      {message && (
        <div className="row-panel">
          <ErrorMsg>{message}</ErrorMsg>
        </div>
      )}
    </>
  );
}
