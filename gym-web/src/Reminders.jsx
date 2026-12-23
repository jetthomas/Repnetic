import { useEffect, useRef } from 'react';
import { getReminders, putReminders } from './api';
import ErrorMsg from './ErrorMsg';
import { turnOffReminders, turnOnPush } from './push';
import useLoad from './useLoad';
import useSubmit from './useSubmit';

const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const HOURS = Array.from({ length: 18 }, (_, i) => i + 5); // 5 in the morning to 10 at night
const hourText = (hour) =>
  new Date(2026, 0, 1, hour).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });

function Row({ id, label, sub, checked, disabled, onChange }) {
  return (
    <div className="row static">
      <label className="row-text" htmlFor={id}>
        {label}
        <span className="row-sub">{sub}</span>
      </label>
      <input
        id={id}
        type="checkbox"
        className="switch"
        role="switch"
        checked={checked}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
      />
    </div>
  );
}

function Time({ id, label, hour, onChange }) {
  return (
    <div className="row static">
      <label className="row-text" htmlFor={id}>
        Time
      </label>
      <select
        id={id}
        className="role-select"
        aria-label={label}
        value={hour}
        onChange={(e) => onChange(Number(e.target.value))}
      >
        {HOURS.map((h) => (
          <option key={h} value={h}>
            {hourText(h)}
          </option>
        ))}
      </select>
    </div>
  );
}

// Account, App: when to be reminded to train and to weigh in, sent as phone notifications
// (reminders.rs). Both start off. push: this browser's pushState, and `off` what to say where it can't
// have them; onPush is told when the browser's question was answered
export default function Reminders({ token, unit, push, off, onPush }) {
  const { data, setData } = useLoad(() => getReminders(token), [token], 'reminders');
  const { message, run } = useSubmit();
  const next = useRef(null); // the newest change not saved yet: days can be tapped faster than they save
  const savedUnit = useRef(unit);

  // Shown at once, and as they were if the save fails. `on`: one was just turned on, which the browser
  // may have to ask about
  function change(now, on = false) {
    const before = data;
    setData(now);
    next.current = now;
    run(async () => {
      try {
        if (on) {
          onPush(await turnOnPush(token, true));
          if (Notification.permission !== 'granted') {
            next.current = null;
            setData(before);
            return;
          }
        }
        while (next.current) {
          const saving = next.current;
          next.current = null;
          await putReminders(token, {
            ...saving,
            zone: Intl.DateTimeFormat().resolvedOptions().timeZone,
            lb: unit === 'lb',
          });
          if (!saving.train && !saving.weigh) await turnOffReminders(token);
        }
      } catch (err) {
        next.current = null;
        setData(before);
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
      <Row
        id="remind-train"
        label="Remind me to train"
        sub={cant ? off : 'Not on days you’ve already trained'}
        checked={!!train}
        // Said once, for both. One turned on before can always be turned off
        disabled={cant && !train}
        onChange={(on) => change({ ...data, train: on ? { days: '135', hour: 18 } : null }, on)}
      />
      {train && (
        <div className="remind row-panel">
          <div className="day-picks" role="group" aria-label="Days to be reminded to train">
            {DAYS.map((name, i) => {
              const day = String(i + 1);
              return (
                <button
                  key={name}
                  type="button"
                  aria-pressed={train.days.includes(day)}
                  aria-label={name}
                  onClick={() => flipDay(day)}
                >
                  <span>{name[0]}</span>
                </button>
              );
            })}
          </div>
          <Time
            id="remind-train-at"
            label="Time to be reminded to train"
            hour={train.hour}
            onChange={(hour) => change({ ...data, train: { ...train, hour } })}
          />
        </div>
      )}
      <Row
        id="remind-weigh"
        label="Remind me to weigh in"
        sub="Every day, unless you already have"
        checked={!!weigh}
        disabled={cant && !weigh}
        onChange={(on) => change({ ...data, weigh: on ? { hour: 7 } : null }, on)}
      />
      {weigh && (
        <div className="remind row-panel">
          <Time
            id="remind-weigh-at"
            label="Time to be reminded to weigh in"
            hour={weigh.hour}
            onChange={(hour) => change({ ...data, weigh: { hour } })}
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
