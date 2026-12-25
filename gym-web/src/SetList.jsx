import { typeName } from './setTypes';
import { fromKg, weightUnit } from './units';
import { num, t, TIMES } from './text';

// One exercise's sets in a finished workout, on its page and on a PT's view of it
export default function SetList({ sets }) {
  const unit = weightUnit();
  return (
    <ol className="set-list">
      {sets.map((s, j) => (
        // Its parts spaced apart with em spaces, not dotted: "Warm-up  L  80 kg × 8  RIR 2"
        <li key={j}>
          {s.type && (
            <span className="row-sub">
              {typeName(s.type)}
              {'\u2003'}
            </span>
          )}
          {s.side && `${s.side}\u2003`}
          {num(fromKg(s.weightKg + (s.bodyWeightKg ?? 0), unit))} {unit} {TIMES} {s.reps}
          {/* A bodyweight set's load is the body weight plus what was added */}
          {s.bodyWeightKg != null && (
            <span className="row-sub">
              {s.weightKg
                ? t('setList.bodyWeight', { weight: fromKg(s.weightKg, unit) })
                : t('setList.bodyWeight2')}
            </span>
          )}
          {s.rir != null && <span className="row-sub">{t('setList.rir', { rir: s.rir })}</span>}
        </li>
      ))}
    </ol>
  );
}
