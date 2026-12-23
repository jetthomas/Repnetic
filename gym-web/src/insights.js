import targets from './targets.js';
import { fromKg } from './units.js';
import { roundToTenth } from './utils.js';

// The What's working card: the member's weeks of food next to their weeks of training, as GET
// /me/insights gives them. It only ever says "in weeks you…", never that one thing caused the other,
// and only shows a pattern where eating or logging more went with training better: it's not here to
// tell anyone to eat less

// A week counts with food on this many days and a workout; the patterns wait for this many weeks
const FOOD_DAYS = 4;
export const WEEKS = 6;
// Each side of a comparison needs this many weeks, or one odd week decides it
const EACH_SIDE = 3;
// How many of the exercises they do most are looked at; Your lifts shows more (YourLifts.jsx)
const LIFTS = 3;
// The smallest difference worth saying: kg a week on a one-rep max, and a share of the sets
const LIFT_GAP_KG = 0.25;
const SETS_GAP = 0.05;

const counts = (w) => w.foodDays >= FOOD_DAYS && w.workouts > 0;

// The weeks that count so far. This one waits until it's over: half a week of sets would look like
// a bad week
export const goodWeeks = (weeks) => weeks.slice(0, -1).filter(counts).length;

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

// What this week has, and what it still needs before it counts
export function thisWeek(weeks) {
  const w = weeks.at(-1);
  if (counts(w)) return 'This week has enough food and a workout. It counts once the week is over.';
  if (!w.foodDays && !w.workouts)
    return `This week counts once it has food on ${FOOD_DAYS} days and a workout.`;
  const has = [
    w.foodDays && `food on ${plural(w.foodDays, 'day')}`,
    w.workouts && plural(w.workouts, 'workout'),
  ];
  const short = FOOD_DAYS - w.foodDays;
  const needs = [
    short > 0 && `${short} more ${short === 1 ? 'day' : 'days'} of food`,
    !w.workouts && 'one workout',
  ];
  const list = (parts) => parts.filter(Boolean).join(' and ');
  const need = list(needs);
  return `This week has ${list(has)}. ${need[0].toUpperCase()}${need.slice(1)} and it counts.`;
}

const average = (numbers) => numbers.reduce((sum, n) => sum + n, 0) / numbers.length;

// The middle value, to the nearest `step`: a round number to read, and weeks that were all much the
// same end up on one side of it, which leaves nothing to compare
function middle(numbers, step) {
  const sorted = numbers.toSorted((a, b) => a - b);
  const half = sorted.length / 2;
  const median = (sorted[Math.floor(half)] + sorted[Math.ceil(half) - 1]) / 2;
  return Math.round(median / step) * step;
}

// `value`'s average in the weeks `isMore` picks, then in the rest. Null without enough of both
function compare(weeks, isMore, value) {
  const sides = [weeks.filter(isMore), weeks.filter((w) => !isMore(w))];
  if (sides.some((side) => side.length < EACH_SIDE)) return null;
  return sides.map((side) => ({ weeks: side.length, value: average(side.map(value)) }));
}

// Up to three patterns, each { title, measure, rows: [more, less] } with rows of
// { label, weeks, value, text }. Plus only: the server sends free members no `lifts`
export function patterns({ weeks, lifts, profile }, unit) {
  const good = weeks
    .map((w, i) => ({ ...w, i }))
    .slice(0, -1)
    .filter(counts);
  const found = [];
  const add = (title, measure, labels, sides, text) =>
    found.push({
      title,
      measure,
      rows: sides.map((side, i) => ({ ...side, label: labels[i], text: text(side.value) })),
    });

  const protein =
    (profile && targets(profile)?.proteinG) ??
    middle(
      good.map((w) => w.avgProteinG),
      5,
    );
  for (const { name, est1rmKg: best } of lifts.slice(0, LIFTS)) {
    // How much the lift moved since the last week that had it, a week
    const moved = good.flatMap((w) => {
      const before = best.findLastIndex((kg, i) => i < w.i && kg != null);
      if (best[w.i] == null || before < 0) return [];
      return [{ ...w, change: (best[w.i] - best[before]) / (w.i - before) }];
    });
    const sides = compare(
      moved,
      (w) => w.avgProteinG >= protein,
      (w) => w.change,
    );
    // It has to have gone up, not only dropped more slowly
    if (!sides || sides[0].value <= 0 || sides[0].value - sides[1].value < LIFT_GAP_KG) continue;
    add(
      `${name} went up faster in weeks you averaged ${protein} g or more protein`,
      'Estimated one-rep max, average change a week',
      [`${protein} g or more`, `Under ${protein} g`],
      sides,
      (kg) => {
        const change = roundToTenth(fromKg(kg, unit));
        const sign = change > 0 ? '+' : change < 0 ? '−' : '';
        return `${sign}${Math.abs(change).toFixed(1)}\u00a0${unit}`;
      },
    );
    break; // the one they do most is enough
  }

  const addSets = (title, labels, isMore) => {
    const sides = compare(good, isMore, (w) => w.sets)?.map((side) => ({
      ...side,
      value: Math.round(side.value), // as shown, so a pattern never shows two equal numbers
    }));
    if (sides && sides[0].value > sides[1].value * (1 + SETS_GAP))
      add(title, 'Working sets, average a week', labels, sides, (n) =>
        plural(n, 'set').replace(' ', '\u00a0'),
      );
  };
  const kcal = middle(
    good.map((w) => w.avgKcal),
    50,
  );
  const kcalText = kcal.toLocaleString();
  addSets(
    `You did more sets in weeks you averaged ${kcalText} kcal or more`,
    [`${kcalText} or more`, `Under ${kcalText}`],
    (w) => w.avgKcal >= kcal,
  );
  addSets(
    `You trained more in weeks you logged food on ${FOOD_DAYS + 1} or more days`,
    [`${FOOD_DAYS + 1} days or more`, `${FOOD_DAYS} days`],
    (w) => w.foodDays > FOOD_DAYS,
  );
  return found;
}
