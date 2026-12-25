import { LOCALE, t } from './text';

// Why a calorie estimate is higher than the member's answers came to (targets.js), or nothing.
// `target` is targets()' answer
export default function TargetNote({ target }) {
  const { raised } = target;
  if (!raised) return null;
  return (
    <div className="target-note">
      <h2 className="card-title">
        {raised.under18 ? t('targetNote.noCaloriesTakenOff') : t('targetNote.yourTargetWasRaised')}
      </h2>
      <p className="row-sub">
        {raised.under18
          ? t('targetNote.youreUnder18SoThis')
          : t('targetNote.yourAnswersCameToKcal', {
              from: raised.from.toLocaleString(LOCALE),
              min: raised.min.toLocaleString(LOCALE),
            })}
      </p>
    </div>
  );
}
