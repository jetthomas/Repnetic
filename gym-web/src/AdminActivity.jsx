import { useState } from 'react';
import { getStats } from './api';
import BarChart from './BarChart';
import ErrorMsg from './ErrorMsg';
import { busiest, chartTop, lastDays, loginCharts, total } from './perDay';
import Skeleton from './Skeleton';
import useLoad from './useLoad';
import { dayKey } from './week';
import { t } from './text';

// Admin's Activity tab: logins and failed logins per day, over the last 30 days or the days picked.
// It starts at 30 days each time it opens
export default function AdminActivity({ token }) {
  const [range, setRange] = useState(() => lastDays(30));
  // useLoad: a slow answer for the days picked before can't replace the newer one
  const { data: stats, error } = useLoad(
    () => getStats(token, range.from, range.to),
    [token, range],
    `stats-${range.from}-${range.to}`,
  );
  // Typed dates skip min and max. A From after To, or a year typed a digit at a time (0002), would
  // crash the charts or draw 700,000 bars; the API refuses them too (check_range) and says why
  const days = (new Date(range.to) - new Date(range.from)) / 86_400_000;
  const charts = stats && days >= 0 && days <= 365 ? loginCharts(stats, range) : [];
  const chartMax = chartTop(charts);

  return (
    <>
      <div className="range-picker">
        <label>
          {t('adminActivity.from')}
          <input
            type="date"
            value={range.from}
            max={range.to}
            // Clearing the field gives '', which isn't a day
            onChange={(e) => e.target.value && setRange({ ...range, from: e.target.value })}
          />
        </label>
        <label>
          {t('adminActivity.to')}
          <input
            type="date"
            value={range.to}
            min={range.from}
            max={dayKey(new Date())}
            onChange={(e) => e.target.value && setRange({ ...range, to: e.target.value })}
          />
        </label>
        {[7, 30, 90].map((n) => (
          <button
            key={n}
            className="outline-btn"
            type="button"
            onClick={() => setRange(lastDays(n))}
          >
            {t('adminActivity.days', { number: n })}
          </button>
        ))}
      </div>
      <ErrorMsg>{error}</ErrorMsg>
      {!stats && !error && <Skeleton lines={4} />}
      <div className="chart-grid">
        {charts.map(({ title, data, tone, alertAt }) => {
          return (
            <BarChart
              key={title}
              title={title}
              data={data}
              max={chartMax}
              tone={tone}
              alertAt={alertAt}
              total={total(data)}
              summary={busiest(data)}
            />
          );
        })}
      </div>
    </>
  );
}
