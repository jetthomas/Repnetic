import { Ring } from './CaloriesScreen';
import { clock } from './Draft';
import Odometer from './Odometer';
import { t } from './text';

// The rest timer: a pill at the bottom while a rest runs. `left` and `total` are in ms;
// onMove(ms) moves the end of the rest by ms; onSkip ends it now
export default function RestBar({ left, total, onMove, onSkip }) {
  return (
    <div className="rest-bar">
      {/* Empties as the rest runs down. ±15 s moves the end, so the share left stays right */}
      <Ring value={left} max={total} />
      <span className="rest-time" role="timer" aria-label={t('restBar.restTimeLeft')}>
        <Odometer text={clock(left)} />
      </span>
      {/* Dropping below zero just ends the rest, like Skip */}
      <button
        className="rest-btn"
        type="button"
        aria-label={t('restBar.n15SecondsLess')}
        onClick={() => onMove(-15000)}
      >
        {t('restBar.less15')}
      </button>
      <button
        className="rest-btn"
        type="button"
        aria-label={t('restBar.n15SecondsMore')}
        onClick={() => onMove(15000)}
      >
        {t('restBar.more15')}
      </button>
      <button className="rest-btn skip" type="button" onClick={onSkip}>
        {t('restBar.skip')}
      </button>
    </div>
  );
}
