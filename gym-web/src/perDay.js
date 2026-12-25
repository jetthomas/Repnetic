import { atNoon, addDays, dayKey } from './week.js';
import { LOCALE, t } from './text.js';

// One { label, value } per day from `from` to `to` (YYYY-MM-DD, both included), with 0 for days the API left out
export default function perDay(rows, kind, from, to) {
  const counts = new Map(rows.filter((r) => r.kind === kind).map((r) => [r.day, r.n]));
  const out = [];
  for (let day = from; day <= to; day = addDays(day, 1)) {
    out.push({
      label: new Date(atNoon(day)).toLocaleDateString(LOCALE, {
        day: 'numeric',
        month: 'short',
      }),
      value: counts.get(day) ?? 0,
    });
  }
  return out;
}

// The last `n` days, ending today, as YYYY-MM-DD
export function lastDays(n) {
  const to = dayKey(new Date());
  return { from: addDays(to, 1 - n), to };
}

export const total = (data) => data.reduce((s, d) => s + d.value, 0);

// Logins and failed logins per day over `range` ({ from, to }): the Activity page's charts, and
// the Admin tiles' totals
export const loginCharts = (stats, { from, to }) => [
  { title: t('perDay.loginsPerDay'), data: perDay(stats, 'login', from, to) },
  // Orange normally; a day over 20 turns red
  {
    title: t('perDay.failedLoginsPerDay'),
    data: perDay(stats, 'login_failed', from, to),
    tone: 'warn',
    alertAt: 20,
  },
];

// The top of the scale for charts drawn side by side, so their bars compare. Rounded up to even, so the
// middle gridline is a whole number
export const chartTop = (charts) =>
  2 * Math.ceil(Math.max(1, ...charts.flatMap((c) => c.data.map((d) => d.value))) / 2);

// The line under a chart
export function busiest(data) {
  const peak = data.reduce((a, b) => (b.value > a.value ? b : a));
  return peak.value
    ? t('perDay.busiestDayWith', { label: peak.label, value: peak.value })
    : t('perDay.noneInTheseDays');
}
