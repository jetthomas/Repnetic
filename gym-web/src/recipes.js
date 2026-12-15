// High-protein recipes for the Recipes screen (Plus). Built from the popular foods list
// (commonFoods.js), so their numbers are the USDA's. Each has at least 30% of its calories from
// protein, the line swaps.js draws for "low in protein". Seasoning the method mentions (soy sauce,
// spices, lemon) isn't counted: a splash is a few calories
import { COMMON_FOODS } from './commonFoods.js';
import { forGrams, total } from './meals.js';

const popular = (name) => COMMON_FOODS.find((f) => f.name === name);

// [name, the meal it's for, servings it makes, method (a step a line), [[popular food, grams]...]]
const ROWS = [
  [
    'Protein oats',
    'breakfast',
    1,
    'Simmer the oats in the milk for 4–5 minutes, stirring, until thick.\nTake it off the heat and stir in the whey.\nTop with the blueberries.',
    [
      ['Oats', 50],
      ['Milk, skimmed', 250],
      ['Whey protein powder', 30],
      ['Blueberries', 80],
    ],
  ],
  [
    'Egg white omelette with spinach and mushrooms',
    'breakfast',
    1,
    'Fry the sliced mushrooms in a non-stick pan for 3 minutes, then stir in the spinach until it wilts.\nWhisk the egg with the egg whites, pour it over and cook until just set.\nFold it over and serve with the toast.',
    [
      ['Egg', 50],
      ['Egg white', 165],
      ['Mushrooms', 80],
      ['Spinach', 30],
      ['Wholemeal bread', 32],
    ],
  ],
  [
    'Turkey and cottage cheese bagel',
    'breakfast',
    1,
    'Toast the bagel.\nSpread it with the cottage cheese, then top with the turkey and sliced tomato.',
    [
      ['Bagel', 105],
      ['Cottage cheese', 100],
      ['Turkey breast, cooked', 75],
      ['Tomato', 60],
    ],
  ],
  [
    'Berry protein yogurt',
    'breakfast',
    1,
    'Stir the whey into the yogurt until smooth.\nTop with the raspberries and chia seeds.',
    [
      ['Greek yogurt, fat-free', 250],
      ['Whey protein powder', 15],
      ['Raspberries', 80],
      ['Chia seeds', 10],
    ],
  ],
  [
    'Chicken and quinoa salad',
    'lunch',
    2,
    'Cook the quinoa and leave it to cool.\nSlice the chicken and chop the cucumber and tomatoes.\nToss everything with the spinach and crumble the feta over.',
    [
      ['Chicken breast, cooked', 300],
      ['Quinoa, cooked', 300],
      ['Cucumber', 160],
      ['Tomato', 246],
      ['Spinach', 60],
      ['Feta', 40],
    ],
  ],
  [
    'Tuna pasta salad',
    'lunch',
    2,
    'Cook the pasta, drain it and cool it under cold water.\nMix the drained tuna with the yogurt.\nStir in the pasta, sweetcorn and chopped pepper. Season with black pepper and a squeeze of lemon.',
    [
      ['Pasta, cooked', 300],
      ['Tuna, canned in water', 200],
      ['Greek yogurt, fat-free', 100],
      ['Sweetcorn', 100],
      ['Red pepper', 119],
    ],
  ],
  [
    'Turkey and hummus wrap',
    'lunch',
    1,
    'Spread the hummus over the wrap.\nLayer on the turkey, spinach and sliced tomato, then roll it up tightly.',
    [
      ['Tortilla wrap', 48],
      ['Turkey breast, cooked', 100],
      ['Hummus', 30],
      ['Spinach', 20],
      ['Tomato', 60],
    ],
  ],
  [
    'Prawn noodle stir-fry',
    'lunch',
    2,
    'Stir-fry the broccoli, sliced pepper and mushrooms in a hot non-stick pan with a splash of water for 4 minutes.\nAdd the prawns and cooked noodles and toss for 2 minutes until hot.\nSeason with soy sauce.',
    [
      ['Prawns, cooked', 300],
      ['Egg noodles, cooked', 300],
      ['Broccoli', 160],
      ['Red pepper', 119],
      ['Mushrooms', 80],
    ],
  ],
  [
    'Chicken pasta',
    'dinner',
    2,
    'Cook the pasta.\nSoften the chopped onion in a non-stick pan with a splash of water, add the chopped tomatoes and simmer for 10 minutes.\nStir in the sliced chicken and the spinach until it wilts, then toss with the pasta.',
    [
      ['Chicken breast, cooked', 300],
      ['Pasta, cooked', 360],
      ['Tomato', 369],
      ['Onion', 110],
      ['Spinach', 60],
    ],
  ],
  [
    'Lean beef chilli with rice',
    'dinner',
    4,
    'Brown the mince in a large pan, then add the chopped onion and peppers for 5 minutes.\nAdd the chopped tomatoes, the drained kidney beans and chilli powder and cumin to taste. Simmer for 20–25 minutes.\nServe over the rice.',
    [
      ['Beef mince, 5% fat, raw', 500],
      ['Kidney beans, canned', 240],
      ['Onion', 110],
      ['Red pepper', 238],
      ['Tomato', 492],
      ['Brown rice, cooked', 600],
    ],
  ],
  [
    'Salmon with sweet potato and green beans',
    'dinner',
    1,
    'Bake the sweet potato at 200°C for 40–45 minutes, until soft.\nBake the salmon on a lined tray for the last 12–15 minutes.\nSteam or boil the green beans for 4 minutes.',
    [
      ['Salmon, cooked', 150],
      ['Sweet potato, baked', 150],
      ['Green beans', 100],
    ],
  ],
  [
    'Cod with potatoes and peas',
    'dinner',
    2,
    'Boil the potatoes for 15–20 minutes, adding the peas for the last 3.\nBake the cod at 200°C for 12–15 minutes, until it flakes.\nSeason with lemon and black pepper.',
    [
      ['Cod, cooked', 300],
      ['Potato, boiled', 400],
      ['Peas', 160],
    ],
  ],
  [
    'Tofu and broccoli stir-fry',
    'dinner',
    2,
    'Press the tofu dry, cut it into cubes and fry it in a non-stick pan until golden.\nAdd the broccoli, mushrooms and sliced pepper with a splash of water and stir-fry for 5 minutes.\nSeason with soy sauce and serve with the rice.',
    [
      ['Tofu, firm', 400],
      ['Broccoli', 200],
      ['Mushrooms', 160],
      ['Red pepper', 119],
      ['Brown rice, cooked', 150],
    ],
  ],
  [
    'Steak with baked potato and asparagus',
    'dinner',
    1,
    'Bake the potato at 200°C for about an hour.\nSear the steak in a very hot pan for 2–4 minutes a side, then rest it for 5 minutes.\nGrill or pan-fry the asparagus for 4 minutes.',
    [
      ['Sirloin steak, cooked', 150],
      ['Potato, baked', 173],
      ['Asparagus', 80],
    ],
  ],
  [
    'Banana protein shake',
    'snacks',
    1,
    'Blend the milk, banana and whey until smooth.',
    [
      ['Milk, skimmed', 300],
      ['Banana', 118],
      ['Whey protein powder', 30],
    ],
  ],
  [
    'Tuna rice cakes',
    'snacks',
    1,
    'Mix the drained tuna with the yogurt and black pepper.\nSpread it over the rice cakes and top with sliced cucumber.',
    [
      ['Rice cake', 27],
      ['Tuna, canned in water', 100],
      ['Greek yogurt, fat-free', 30],
      ['Cucumber', 80],
    ],
  ],
];

// { name, meal, servings, method, foods }, each food as the Add food sheet would log it
export const RECIPES = ROWS.map(([name, meal, servings, method, parts]) => ({
  name,
  meal,
  servings,
  method,
  foods: parts.map(([food, grams]) => forGrams(popular(food), grams)),
}));

// Whether the ready-made recipes show, on the Recipes page and in Add food: on unless the member
// turned them off, kept on this device like the tab switches
export const readyMadeShown = () => localStorage.getItem('show-ready-recipes') !== '0';
export const showReadyMade = (on) => localStorage.setItem('show-ready-recipes', on ? '1' : '0');
// Whether recipes show at all: the Recipes row on Calories and the list in Add food (Account's switch)
export const recipesShown = () => localStorage.getItem('show-recipes') !== '0';
export const showRecipes = (on) => localStorage.setItem('show-recipes', on ? '1' : '0');

// `eaten` servings of a recipe as one food entry: "Chicken pasta (1 serving)", with the recipe's
// totals divided by the servings it makes. Whole calories, as the API takes them
export function serving(recipe, eaten = 1) {
  const share = (field) => (total(recipe.foods, field) * eaten) / recipe.servings;
  return {
    name: `${recipe.name} (${eaten} serving${eaten === 1 ? '' : 's'})`,
    kcal: Math.round(share('kcal')),
    proteinG: Math.round(share('proteinG') * 10) / 10,
    carbsG: Math.round(share('carbsG') * 10) / 10,
    fatG: Math.round(share('fatG') * 10) / 10,
  };
}
