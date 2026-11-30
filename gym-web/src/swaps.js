// Better swaps for the Calories screen (SwapsCard.jsx): a like-for-like swap for a logged food that's
// low in protein and high in fat, and high-protein meal ideas. Both come from the popular foods list
// (commonFoods.js), so their numbers are the USDA's
import { COMMON_FOODS } from './commonFoods.js';
import { forGrams } from './meals.js';

const popular = (name) => COMMON_FOODS.find((f) => f.name === name);

// Under 30% of its calories from protein and over half from fat, in an entry of 100 kcal or more:
// cheddar, nuts and chocolate are; salmon, eggs and a knob of butter aren't
export const lowProteinHighFat = (f) =>
  f.kcal >= 100 && (4 * f.proteinG) / f.kcal < 0.3 && (9 * f.fatG) / f.kcal > 0.5;

// What the food is, from its name, and the popular food to try instead. First match wins, so
// "cream cheese" is a cheese
const SWAPS = [
  [/cheese|cheddar|mozzarella|feta|brie|halloumi|parmesan/i, 'Cottage cheese'],
  [/mince|burger|meatball/i, 'Beef mince, 5% fat, raw'],
  [/bacon|sausage|salami|pepperoni|chorizo|hot dog|pork/i, 'Turkey breast, cooked'],
  [/egg|omelette/i, 'Egg white'],
  [/mayo|dressing|hummus|\bdip\b|cream/i, 'Greek yogurt, fat-free'],
  [
    /nut|almond|walnut|cashew|pecan|pistachio|chocolate|crisps|chips|biscuit|cookie|cake|pastry|croissant/i,
    'Greek yogurt, fat-free',
  ],
];

// Each logged food that's low in protein and high in fat and has a swap: { food, swap }, the swap at
// its usual portion, as the Add food sheet would log it
export function swapsFor(entries) {
  return entries.filter(lowProteinHighFat).flatMap((food) => {
    const match = SWAPS.find(([pattern]) => pattern.test(food.name));
    if (!match) return [];
    const swap = popular(match[1]);
    return [{ food, swap: forGrams(swap, swap.grams) }];
  });
}

// [name, the meal it's logged to, [popular food, grams]...]
const IDEAS = [
  [
    'Greek yogurt, oats and berries',
    'breakfast',
    [
      ['Greek yogurt, fat-free', 200],
      ['Oats', 30],
      ['Blueberries', 80],
    ],
  ],
  [
    'Tuna and chickpea salad',
    'lunch',
    [
      ['Tuna, canned in water', 100],
      ['Chickpeas, canned', 100],
      ['Tomato', 123],
      ['Spinach', 30],
    ],
  ],
  [
    'Chicken, rice and broccoli',
    'dinner',
    [
      ['Chicken breast, cooked', 150],
      ['White rice, cooked', 180],
      ['Broccoli', 80],
    ],
  ],
  [
    'Cottage cheese and pineapple',
    'snacks',
    [
      ['Cottage cheese', 150],
      ['Pineapple', 80],
    ],
  ],
];

// { name, meal, foods }, each food as the Add food sheet would log it
export const MEAL_IDEAS = IDEAS.map(([name, meal, parts]) => ({
  name,
  meal,
  foods: parts.map(([food, grams]) => forGrams(popular(food), grams)),
}));
