import { t } from './text.js';

// Set types, as the API stores them; a set with no type is a normal working set.
// In the order a set's menu lists them
export const SET_TYPES = [
  [null, t('setTypes.normalSet')],
  ['warmup', t('setTypes.warmUp')],
  ['drop', t('setTypes.dropSet')],
  ['failure', t('setTypes.toFailure')],
];

export const LETTER = { warmup: 'W', drop: 'D', failure: 'F' };

export const typeName = (type) => SET_TYPES.find(([t]) => t === (type ?? null))[1];

// What a set's row is called: "W", "D" or "F" for a typed set, else its number among the normal
// sets, so a warm-up doesn't make the first working set "2". One side of a unilateral pair adds
// L or R, and both sides of a pair share the number ("2L", "2R")
export function setLabel(sets, j) {
  const s = sets[j];
  if (s.type) return `${LETTER[s.type]}${s.side ?? ''}`;
  const n = sets.slice(0, j + 1).filter((x) => !x.type && x.side !== 'R').length;
  return `${n}${s.side ?? ''}`;
}
