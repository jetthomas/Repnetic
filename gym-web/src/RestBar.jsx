import { Ring } from './CaloriesScreen';
import { clock } from './Draft';
import { Timer } from './icons';
import Odometer from './Odometer';

// The rest timer: a pill at the bottom while a rest runs. `left` and `total` are in ms;
// onMove(ms) moves the end of the rest by ms; onSkip ends it now
export default function RestBar({ left, total, onMove, onSkip }) {
  return (
    <div className="rest-bar">
      <Timer size={18} />
      {/* Phones show this ring, emptying as the rest runs down, in place of the icon and the word Rest.
          ±15 s moves the end, so the share left stays right */}
      <Ring value={left} max={total} />
      <span className="rest-label">Rest</span>
      <span className="rest-time" role="timer" aria-label="Rest time left">
        <Odometer text={clock(left)} />
      </span>
      {/* Dropping below zero just ends the rest, like Skip */}
      <button
        className="rest-btn"
        type="button"
        aria-label="15 seconds less"
        onClick={() => onMove(-15000)}
      >
        −15s
      </button>
      <button
        className="rest-btn"
        type="button"
        aria-label="15 seconds more"
        onClick={() => onMove(15000)}
      >
        +15s
      </button>
      <button className="rest-btn skip" type="button" onClick={onSkip}>
        Skip
      </button>
    </div>
  );
}
