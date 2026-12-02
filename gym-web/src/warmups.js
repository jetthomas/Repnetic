import plates from './plates.js';

// Each warm-up as a share of the working weight, and its reps. 0 is the empty bar
const STEPS = [
  [0, 10],
  [0.4, 5],
  [0.6, 3],
  [0.8, 2],
];

// The warm-up sets before a working set of `work` (in the member's unit), on `bar` with the plates
// `have`: [{ weight, reps }]. Each weight is rounded down to what the plates can make. One that comes
// out no heavier than the set before it, or not lighter than the working set, is left out
export default function warmups(work, bar, have) {
  const sets = [];
  for (const [share, reps] of STEPS) {
    const { total } = plates(work * share, bar, have);
    if (total < work && total > (sets.at(-1)?.weight ?? 0)) sets.push({ weight: total, reps });
  }
  return sets;
}
