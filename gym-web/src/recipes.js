// High-protein recipes for the Recipes screen (Plus). Built from the popular foods list
// (commonFoods.js), so their numbers are the USDA's. Each has at least 30% of its calories from
// protein, the line swaps.js draws for "low in protein". Seasoning the method mentions (soy sauce,
// spices, lemon) isn't counted: a splash is a few calories
import { popularFood } from './commonFoods.js';
import { forGrams, total } from './meals.js';
import { roundToTenth } from './utils.js';
import { t } from './text.js';

// [name, the meal it's for, servings it makes, method (a step a line), [[popular food, grams]...]]
const ROWS = [
  [
    t('recipes.proteinOats'),
    'breakfast',
    1,
    t('recipes.proteinOatsMethod'),
    [
      ['Oats', 50],
      ['Milk, skimmed', 250],
      ['Whey protein powder', 30],
      ['Blueberries', 80],
    ],
  ],
  [
    t('recipes.eggWhiteOmeletteWithSpinachAndMushrooms'),
    'breakfast',
    1,
    t('recipes.eggWhiteOmeletteWithSpinachAndMushroomsMethod'),
    [
      ['Egg', 50],
      ['Egg white', 165],
      ['Mushrooms', 80],
      ['Spinach', 30],
      ['Wholemeal bread', 32],
    ],
  ],
  [
    t('recipes.turkeyAndCottageCheeseBagel'),
    'breakfast',
    1,
    t('recipes.turkeyAndCottageCheeseBagelMethod'),
    [
      ['Bagel', 105],
      ['Cottage cheese', 100],
      ['Turkey breast, cooked', 75],
      ['Tomato', 60],
    ],
  ],
  [
    t('recipes.berryProteinYogurt'),
    'breakfast',
    1,
    t('recipes.berryProteinYogurtMethod'),
    [
      ['Greek yogurt, fat-free', 250],
      ['Whey protein powder', 15],
      ['Raspberries', 80],
      ['Chia seeds', 10],
    ],
  ],
  [
    t('recipes.chickenAndQuinoaSalad'),
    'lunch',
    2,
    t('recipes.chickenAndQuinoaSaladMethod'),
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
    t('recipes.tunaPastaSalad'),
    'lunch',
    2,
    t('recipes.tunaPastaSaladMethod'),
    [
      ['Pasta, cooked', 300],
      ['Tuna, canned in water', 200],
      ['Greek yogurt, fat-free', 100],
      ['Sweetcorn', 100],
      ['Red pepper', 119],
    ],
  ],
  [
    t('recipes.turkeyAndHummusWrap'),
    'lunch',
    1,
    t('recipes.turkeyAndHummusWrapMethod'),
    [
      ['Tortilla wrap', 48],
      ['Turkey breast, cooked', 100],
      ['Hummus', 30],
      ['Spinach', 20],
      ['Tomato', 60],
    ],
  ],
  [
    t('recipes.prawnNoodleStirFry'),
    'lunch',
    2,
    t('recipes.prawnNoodleStirFryMethod'),
    [
      ['Prawns, cooked', 300],
      ['Egg noodles, cooked', 300],
      ['Broccoli', 160],
      ['Red pepper', 119],
      ['Mushrooms', 80],
    ],
  ],
  [
    t('recipes.chickenPasta'),
    'dinner',
    2,
    t('recipes.chickenPastaMethod'),
    [
      ['Chicken breast, cooked', 300],
      ['Pasta, cooked', 360],
      ['Tomato', 369],
      ['Onion', 110],
      ['Spinach', 60],
    ],
  ],
  [
    t('recipes.leanBeefChilliWithRice'),
    'dinner',
    4,
    t('recipes.leanBeefChilliWithRiceMethod'),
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
    t('recipes.salmonWithSweetPotatoAndGreenBeans'),
    'dinner',
    1,
    t('recipes.salmonWithSweetPotatoAndGreenBeansMethod'),
    [
      ['Salmon, cooked', 150],
      ['Sweet potato, baked', 150],
      ['Green beans', 100],
    ],
  ],
  [
    t('recipes.codWithPotatoesAndPeas'),
    'dinner',
    2,
    t('recipes.codWithPotatoesAndPeasMethod'),
    [
      ['Cod, cooked', 300],
      ['Potato, boiled', 400],
      ['Peas', 160],
    ],
  ],
  [
    t('recipes.tofuAndBroccoliStirFry'),
    'dinner',
    2,
    t('recipes.tofuAndBroccoliStirFryMethod'),
    [
      ['Tofu, firm', 400],
      ['Broccoli', 200],
      ['Mushrooms', 160],
      ['Red pepper', 119],
      ['Brown rice, cooked', 150],
    ],
  ],
  [
    t('recipes.steakWithBakedPotatoAndAsparagus'),
    'dinner',
    1,
    t('recipes.steakWithBakedPotatoAndAsparagusMethod'),
    [
      ['Sirloin steak, cooked', 150],
      ['Potato, baked', 173],
      ['Asparagus', 80],
    ],
  ],
  [
    t('recipes.bananaProteinShake'),
    'snacks',
    1,
    t('recipes.bananaProteinShakeMethod'),
    [
      ['Milk, skimmed', 300],
      ['Banana', 118],
      ['Whey protein powder', 30],
    ],
  ],
  [
    t('recipes.tunaRiceCakes'),
    'snacks',
    1,
    t('recipes.tunaRiceCakesMethod'),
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
  foods: parts.map(([food, grams]) => forGrams(popularFood(food), grams)),
}));

// Whether the ready-made recipes show, on the Recipes page and in Add food: on unless the member
// turned them off, kept on this device like the tab switches
export const readyMadeShown = () => localStorage.getItem('show-ready-recipes') !== '0';
export const showReadyMade = (on) => localStorage.setItem('show-ready-recipes', on ? '1' : '0');
// Whether recipes show at all: the Recipes row on Calories and the list in Add food. Off until the member
// turns them on (Account's switch)
export const recipesShown = () => localStorage.getItem('show-recipes') === '1';
export const showRecipes = (on) => localStorage.setItem('show-recipes', on ? '1' : '0');

// `eaten` servings of a recipe as one food entry: "Chicken pasta (1 serving)", with the recipe's
// totals divided by the servings it makes. Whole calories, as the API takes them
export function serving(recipe, eaten = 1) {
  const share = (field) => (total(recipe.foods, field) * eaten) / recipe.servings;
  return {
    name: t('recipes.servings', { name: recipe.name, n: eaten }),
    kcal: Math.round(share('kcal')),
    proteinG: roundToTenth(share('proteinG')),
    carbsG: roundToTenth(share('carbsG')),
    fatG: roundToTenth(share('fatG')),
  };
}
