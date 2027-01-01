// Standard plates in kg, heaviest first
export const PLATES = [25, 20, 15, 10, 5, 2.5, 1.25];
// And in lb. Every one is a whole number of 1.25 steps, so plates() below works for them unchanged
export const LB_PLATES = [45, 35, 25, 10, 5, 2.5];

// The plates and bars in each unit (the first bar is the usual one), and where this device
// remembers the biggest plate to load and the bar. The Plates sheet and the warm-up sets use them
export const KIT = {
  kg: { plates: PLATES, bars: [20, 15], key: 'top-plate', barKey: 'bar' },
  lb: { plates: LB_PLATES, bars: [45, 35], key: 'top-plate-lb', barKey: 'bar-lb' },
};

// The bar this device last used, and the biggest plate it was told to load
export const barFor = (unit) => Number(localStorage.getItem(KIT[unit].barKey)) || KIT[unit].bars[0];
export const topFor = (unit) => Number(localStorage.getItem(KIT[unit].key)) || KIT[unit].plates[0];

// What a bar with these plates on each side weighs
export const loadedWeight = (side, bar) => bar + 2 * side.reduce((sum, p) => sum + p, 0);

// The fewest plates for EACH side of the bar, heaviest first, and the weight they really make.
// `have` is the plates the gym has. `total` is under `target` when the target can't be made (61 kg),
// or the bar alone when it's too light.
export default function plates(target, bar = 20, have = PLATES) {
  // Counted in 1.25 kg steps, so the decimals add up exactly
  // Capped at 1000 steps (1,250 a side): a set can't be over 1000 kg anyway, and a typo of
  // 10,000,000 would otherwise build a 4-million-row table every second
  const steps = Math.min(1000, Math.max(0, Math.floor((target - bar) / 2 / 1.25 + 1e-9)));
  const sizes = have.map((p) => Math.round(p / 1.25));
  // fewest[n] = fewest plates that make exactly n steps; last[n] = the plate added to get there.
  // Heaviest-first can't be used: with only 25s and 20s it would load 25 for 40 and get stuck.
  const fewest = [0];
  const last = [0];
  for (let n = 1; n <= steps; n++) {
    fewest[n] = Infinity;
    for (const s of sizes) {
      if (s <= n && fewest[n - s] + 1 < fewest[n]) {
        fewest[n] = fewest[n - s] + 1;
        last[n] = s;
      }
    }
  }
  let n = steps;
  while (fewest[n] === Infinity) n--;
  const side = [];
  for (; n > 0; n -= last[n]) side.push(last[n] * 1.25);
  side.sort((a, b) => b - a);
  return { side, total: loadedWeight(side, bar) };
}

// The plates on each side for `weight` (in `unit`), on the bar and up to the biggest plate the Plates
// sheet was last told to use. `chosen`: the ones the member put on themselves, while they still make it
export function sideFor(weight, unit, chosen) {
  const bar = barFor(unit);
  if (chosen && loadedWeight(chosen, bar) === weight) return chosen;
  return plates(
    weight,
    bar,
    KIT[unit].plates.filter((p) => p <= topFor(unit)),
  ).side;
}
