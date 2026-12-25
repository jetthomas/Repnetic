import { getProgress } from './api';
import BarChart from './BarChart';
import ErrorMsg from './ErrorMsg';
import Skeleton from './Skeleton';
import { fromKg, weightUnit } from './units';
import useLoad from './useLoad';
import { dayKey } from './week';
import { t } from './text';

// Plus: an exercise's best estimated one-rep max in each workout that had it, oldest first
export default function ProgressChart({ token, exerciseId }) {
  // points: undefined = still loading
  const { data: points, error } = useLoad(
    () => getProgress(token, exerciseId),
    [token, exerciseId],
    `progress-${exerciseId}`,
  );

  if (error) return <ErrorMsg>{error}</ErrorMsg>;
  if (!points) return <Skeleton lines={6} />;
  // BarChart labels its first, middle and last bar, which are only all different from 3 bars up
  if (points.length < 3) {
    return <p className="hint">{t('progressChart.logThisExerciseIn3')}</p>;
  }
  const unit = weightUnit();
  // The day each workout began here, in this phone's time zone: "2026-11-20" -> "11-20"
  const data = points.map((p) => ({
    label: dayKey(new Date(p.at)).slice(5),
    value: Math.round(fromKg(p.est1rmKg, unit)),
  }));
  const best = Math.max(...data.map((d) => d.value));
  return (
    <BarChart
      title={t('progressChart.estimatedOneRepMax', { unit })}
      summary={t('progressChart.yourBestSetInEach', { count: points.length })}
      total={best}
      totalLabel={t('progressChart.best', { unit })}
      data={data}
      // At least 10: bodyweight exercises logged at 0 kg would otherwise divide by 0
      max={Math.max(10, Math.ceil(best / 10) * 10)}
    />
  );
}
