import { rangeCheck } from './numberInput.js';
import { t } from './text.js';

// What each activity level multiplies resting energy by, from 1 (sedentary) to 5 (very active)
const ACTIVITY = [1.2, 1.375, 1.55, 1.725, 1.9];
// Calories added to or taken off a day for each goal
const ADJUST = { lose: -500, maintain: 0, lean_bulk: 250, bulk: 500 };
// The least an estimate gives a day. With no sex given it's the higher one, the safer mistake
const MIN_KCAL = { female: 1200, male: 1500 };

// The goals ADJUST knows, as the forms name them, and what each means
export const GOALS = [
  ['lose', t('targets.loseWeight'), t('targets.n500KcalADayUnder')],
  ['maintain', t('targets.maintain'), t('targets.eatWhatYouBurn')],
  ['lean_bulk', t('targets.leanBulk'), t('targets.n250KcalADayOver')],
  ['bulk', t('targets.bulk'), t('targets.n500KcalADayOver')],
];

// The activity levels, 1 to 5 as targets() takes them (the forms' choices)
export const ACTIVITIES = [
  t('targets.sedentaryDeskJobLittleExercise'),
  t('targets.lightExercise1To3'),
  t('targets.moderateExercise3To5'),
  t('targets.activeExercise6To7'),
  t('targets.veryActivePhysicalJobPlus'),
];

// The calories and macros a member, or their PT, may set (check_profile in nutrition.rs)
const MIN_TARGET = 800;
const MAX_TARGET = 10_000;
const MAX_GRAMS = 1000;
const kcalOk = (kcal) => kcal >= MIN_TARGET && kcal <= MAX_TARGET;
// { error, wait } for each as typed (rangeCheck)
export const kcalCheck = (text) =>
  rangeCheck(text, MIN_TARGET, MAX_TARGET, t('targets.aCalorieTargetMustBe'));
export const gramsCheck = (text) => rangeCheck(text, 0, MAX_GRAMS, t('targets.mustBe1000G'));

// How far their own macros are along, as the API takes them: `all` three or none; `some`: one or two
// of them; `bad`: all three, but making too few or too many calories
export function ownMacros(p) {
  const grams = [p.proteinTargetG, p.carbsTargetG, p.fatTargetG];
  const all = grams.every((g) => g !== null);
  return {
    all,
    some: !all && grams.some((g) => g !== null),
    bad: all && !kcalOk(targets(p).kcal),
  };
}

// Calories from grams: 4 in one of protein or carbs, 9 in one of fat
export const macroKcal = (protein, carbs, fat) => 4 * protein + 4 * carbs + 9 * fat;

// Whole years between a YYYY-MM-DD birth date and today
export function age(birthDate, today = new Date()) {
  const [y, m, d] = birthDate.split('-').map(Number);
  const hadBirthday =
    today.getMonth() + 1 > m || (today.getMonth() + 1 === m && today.getDate() >= d);
  return today.getFullYear() - y - (hadBirthday ? 0 : 1);
}

// In a real target's place while it loads, its numbers hidden on grey (.waiting in index.css)
export const STAND_IN = { kcal: 2000, proteinG: 150, carbsG: 200, fatG: 60 };

// Daily calories and macro grams for a profile, or null when there isn't enough to work them out.
// The member's own macros win (all three, which make the calories), then their own kcalTarget, then
// an estimate (the Mifflin-St Jeor formula). `raised` is there only when that estimate was too low to
// give out: { from, min }, or { from, under18 } where nothing comes off for losing weight (TargetNote.jsx)
export default function targets(p, today = new Date()) {
  const { proteinTargetG: protein, carbsTargetG: carbs, fatTargetG: fat } = p;
  if (protein != null && carbs != null && fat != null)
    return { kcal: macroKcal(protein, carbs, fat), proteinG: protein, carbsG: carbs, fatG: fat };
  let kcal = p.kcalTarget;
  let raised;
  if (!kcal) {
    if (!(p.weightKg && p.heightCm && p.birthDate && p.activity)) return null;
    // The formula has a constant per sex; "prefer not to say" uses the midpoint
    const s = p.sex === 'male' ? 5 : p.sex === 'female' ? -161 : -78;
    const years = age(p.birthDate, today);
    const resting = 10 * p.weightKg + 6.25 * p.heightCm - 5 * years + s;
    const day = (adjust) => Math.round((resting * ACTIVITY[p.activity - 1] + adjust) / 10) * 10;
    const from = day(ADJUST[p.goal] ?? 0);
    const min = MIN_KCAL[p.sex] ?? MIN_KCAL.male;
    const under18 = years < 18 && p.goal === 'lose';
    kcal = Math.max(min, under18 ? day(0) : from);
    if (kcal > from) raised = under18 ? { from, under18 } : { from, min };
  }
  // 2 g of protein per kg of body weight (30% of calories when the weight isn't known), 25% fat, the rest carbs
  const fatG = Math.round((kcal * 0.25) / 9);
  // At most what the fat leaves room for: a heavy member's 2 g per kg can pass a low target on its own
  const room = Math.floor((kcal - fatG * 9) / 4);
  const proteinG = Math.min(room, Math.round(p.weightKg ? 2 * p.weightKg : (kcal * 0.3) / 4));
  const carbsG = Math.max(0, Math.round((kcal - proteinG * 4 - fatG * 9) / 4));
  return { kcal, proteinG, carbsG, fatG, ...(raised && { raised }) };
}
