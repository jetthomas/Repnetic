import { useEffect, useRef, useState } from 'react';
import { getYear } from './api';
import Brand from './Brand';
import ErrorMsg from './ErrorMsg';
import { exportCardImage } from './ExportImage';
import { fromKg, weightUnit } from './units';
import useLoad from './useLoad';
import useModal, { closeOnBackdrop } from './useModal';
import useSubmit from './useSubmit';
import useToday from './useToday';
import { dayKey, longestStreak, workoutDays } from './week';
import { muscleName } from './muscles';
import { dateOf, LOCALE, t } from './text';
import rich from './rich';

const ENOUGH = 5; // workouts in a year before there's a picture worth sharing
const CAR_KG = 1500; // a typical car

// Set to the year whose row this phone last showed
const SHOWN = 'year-row';

// "Your 2026": a row that opens the member's year as one picture to share. Nothing until they've done
// enough that year, or if it can't load. In January it's the year just ended. `seasonal`: only in
// December and January (the dashboard)
export default function YearReview({ token, seasonal }) {
  const [thisYear, month] = useToday().split('-').map(Number);
  const year = month === 1 ? thisYear - 1 : thisYear;
  const shown = !seasonal || month === 12 || month === 1;
  const { data, error } = useLoad(
    () => (shown ? getYear(token, year) : null),
    [token, shown, year],
    `year-${year}`,
  );
  const [open, setOpen] = useState(false);
  const enough = data && data.workouts.length >= ENOUGH;
  useEffect(() => {
    try {
      if (enough) localStorage.setItem(SHOWN, year);
      else if (data) localStorage.removeItem(SHOWN);
    } catch {
      // The phone is full: its place just isn't held next time
    }
  }, [data, enough, year]);
  const expected = !error && localStorage.getItem(SHOWN) === String(year);
  if (!shown || !(data ? enough : expected)) return null;
  return (
    <>
      {/* Its place is held while the year loads, for a member who had it last time, so nothing under it
          moves. Anyone else would see it go again */}
      <button className="year-row" type="button" disabled={!data} onClick={() => setOpen(true)}>
        <span>
          <strong>{t('yearReview.your', { year })}</strong>
          <span className="row-sub">{t('yearReview.yourYearInOnePicture')}</span>
        </span>
        <span aria-hidden="true">{t('yearReview.open')}</span>
      </button>
      {open && <YearDialog year={year} data={data} onClose={() => setOpen(false)} />}
    </>
  );
}

// The whole screen on a phone, a pop-up on a computer
function YearDialog({ year, data, onClose }) {
  const ref = useModal();
  const card = useRef(null);
  const sharing = useSubmit();
  return (
    <dialog
      ref={ref}
      className="year-sheet"
      aria-label={t('yearReview.your', { year })}
      closedby="any"
      onCancel={onClose}
      onClick={closeOnBackdrop(onClose)}
    >
      <YearCard ref={card} year={year} data={data} />
      <ErrorMsg>{sharing.message}</ErrorMsg>
      <div className="year-actions">
        <button className="outline-btn" type="button" onClick={onClose}>
          {t('yearReview.close')}
        </button>
        <button
          className="pill-btn filled"
          type="button"
          disabled={sharing.loading}
          onClick={() =>
            sharing.run(() =>
              exportCardImage(card.current, { name: `repnetic-${year}`, share: true }),
            )
          }
        >
          {sharing.loading ? t('yearReview.makingThePicture') : t('yearReview.share')}
        </button>
      </div>
    </dialog>
  );
}

// The picture itself (.year-card in index.css), which is also what's on screen. No name, photo or
// body weight, as it's made to be posted
function YearCard({ ref, year, data }) {
  const unit = weightUnit();
  const shown = (kg) => Math.round(fromKg(kg, unit)).toLocaleString(LOCALE);
  const trained = workoutDays(data.workouts);
  const records = workoutDays(data.records);
  const cars = Math.round(data.volumeKg / CAR_KG);
  return (
    <div ref={ref} className="year-card">
      <h1>{t('yearReview.my', { year })}</h1>
      <YearDots year={year} trained={trained} records={records} />
      <p className="year-key">
        <i /> {rich('yearReview.trainedNewRecord', [<i className="pr" />])}
      </p>
      <div className="year-lifted">
        <p>{rich('yearReview.lifted', [<strong />], { number: shown(data.volumeKg), unit })}</p>
        {cars > 0 && (
          <p className="row-sub">
            {t('yearReview.asHeavyAsCars', { n: cars, cars: cars.toLocaleString(LOCALE) })}
          </p>
        )}
      </div>
      <dl className="year-stats">
        <div>
          <dt>{t('yearReview.workouts')}</dt>
          <dd>{data.workouts.length}</dd>
        </div>
        <div>
          <dt>{t('yearReview.hours')}</dt>
          <dd>{data.durationSec ? Math.round(data.durationSec / 3600) : '–'}</dd>
        </div>
        <div>
          <dt>{t('yearReview.weeksInARow')}</dt>
          <dd>{longestStreak(trained)}</dd>
        </div>
      </dl>
      <dl className="year-lifts">
        {data.lifts.map((l) => (
          <div key={l.name}>
            <dt>{l.name}</dt>
            <dd>
              {shown(l.est1rmKg)} {unit}
            </dd>
          </div>
        ))}
        {data.muscle && (
          <div className="year-muscle">
            <dt>{t('yearReview.mostTrained')}</dt>
            <dd>{muscleName(data.muscle)[0].toUpperCase() + muscleName(data.muscle).slice(1)}</dd>
          </div>
        )}
      </dl>
      <footer>
        <Brand />
        {t('yearReview.repneticApp')}
      </footer>
    </div>
  );
}

// A dot for every day, a row a month: each kind of day is one path of round dots. The export copies
// index.css onto the <svg> but nothing inside it, so what's inside inherits its colours from there or
// says its own here: stroke is a record's red, currentColor a day trained, faded a day not
function YearDots({ year, trained, records }) {
  const today = dayKey(new Date());
  const lines = { off: '', ahead: '', trained: '', pr: '' };
  for (const d = new Date(year, 0, 1, 12); d.getFullYear() === year; d.setDate(d.getDate() + 1)) {
    const key = dayKey(d);
    const kind = records.has(key)
      ? 'pr'
      : trained.has(key)
        ? 'trained'
        : key > today
          ? 'ahead'
          : 'off';
    lines[kind] += `M${(35.4 + (d.getDate() - 1) * 9.1).toFixed(1)} ${7 + d.getMonth() * 13}h0`;
  }
  return (
    <svg
      className="year-dots"
      viewBox="0 0 312 158"
      role="img"
      aria-label={t('yearReview.daysTrainedInOfThem', {
        days: trained.size,
        year,
        records: records.size,
      })}
    >
      {Array.from({ length: 12 }, (_, m) => (
        <text key={m} x="0" y={11 + m * 13} stroke="none">
          {dateOf(new Date(year, m, 1), { month: 'short' })}
        </text>
      ))}
      <g strokeLinecap="round" strokeWidth="6.8">
        <path d={lines.off} stroke="currentColor" />
        <path d={lines.ahead} stroke="currentColor" strokeWidth="2.2" />
        <path d={lines.trained} stroke="currentColor" strokeOpacity="1" />
        <path d={lines.pr} strokeOpacity="1" />
      </g>
    </svg>
  );
}
