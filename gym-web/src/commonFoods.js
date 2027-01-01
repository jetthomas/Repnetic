import { keyOf, t } from './text.js';

// Popular foods the Add food sheet suggests as the member types, so "banana" fills in itself.
// Per 100 g like a scanned packet, plus a usual portion: a medium banana, 80 g for chopped fruit or
// veg, 100 g of meat or fish. From the USDA's FoodData Central, SR Legacy (April 2018), which is
// public domain. Each row: [name, portion in g, kcal, protein g, carbs g, fat g]
const ROWS = [
  // Fruit
  ['Apple', 182, 52, 0.3, 13.8, 0.2],
  ['Banana', 118, 89, 1.1, 22.8, 0.3],
  ['Orange', 131, 47, 0.9, 11.8, 0.1],
  ['Pear', 178, 57, 0.4, 15.2, 0.1],
  ['Grapes', 80, 69, 0.7, 18.1, 0.2],
  ['Strawberries', 80, 32, 0.7, 7.7, 0.3],
  ['Blueberries', 80, 57, 0.7, 14.5, 0.3],
  ['Raspberries', 80, 52, 1.2, 11.9, 0.7],
  ['Mango', 80, 60, 0.8, 15, 0.4],
  ['Pineapple', 80, 50, 0.5, 13.1, 0.1],
  ['Kiwi', 69, 61, 1.1, 14.7, 0.5],
  ['Peach', 150, 39, 0.9, 9.5, 0.3],
  ['Watermelon', 80, 30, 0.6, 7.6, 0.2],
  ['Avocado', 100, 160, 2, 8.5, 14.7],
  ['Clementine', 88, 53, 0.8, 13.3, 0.3],
  ['Medjool date', 24, 277, 1.8, 75, 0.2],
  ['Raisins', 30, 299, 3.3, 79.3, 0.3],
  ['Cherries', 80, 63, 1.1, 16, 0.2],
  ['Plum', 66, 46, 0.7, 11.4, 0.3],
  // Vegetables
  ['Broccoli', 80, 34, 2.8, 6.6, 0.4],
  ['Carrot', 61, 41, 0.9, 9.6, 0.2],
  ['Spinach', 30, 23, 2.9, 3.6, 0.4],
  ['Tomato', 123, 18, 0.9, 3.9, 0.2],
  ['Cucumber', 80, 15, 0.7, 3.6, 0.1],
  ['Romaine lettuce', 30, 17, 1.2, 3.3, 0.3],
  ['Red pepper', 119, 26, 1, 6, 0.3],
  ['Onion', 110, 40, 1.1, 9.3, 0.1],
  ['Mushrooms', 80, 22, 3.1, 3.3, 0.3],
  ['Peas', 80, 78, 5.2, 14.3, 0.3],
  ['Sweetcorn', 80, 67, 2.3, 14.3, 1.2],
  ['Green beans', 80, 31, 1.8, 7, 0.2],
  ['Courgette', 80, 17, 1.2, 3.1, 0.3],
  ['Cauliflower', 80, 25, 1.9, 5, 0.3],
  ['Kale', 30, 35, 2.9, 4.4, 1.5],
  ['Asparagus', 80, 20, 2.2, 3.9, 0.1],
  ['Potato, boiled', 150, 86, 1.7, 20, 0.1],
  ['Potato, baked', 173, 93, 2.5, 21.2, 0.1],
  ['Sweet potato, baked', 114, 90, 2, 20.7, 0.2],
  ['Oven chips', 100, 168, 2.7, 28.7, 5.2],
  // Rice, pasta, bread and grains
  ['White rice, cooked', 180, 130, 2.7, 28.2, 0.3],
  ['Brown rice, cooked', 180, 123, 2.7, 25.6, 1],
  ['Pasta, cooked', 180, 158, 5.8, 30.9, 0.9],
  ['Oats', 40, 379, 13.2, 67.7, 6.5],
  ['White bread', 29, 266, 8.9, 49.4, 3.3],
  ['Wholemeal bread', 32, 252, 12.5, 42.7, 3.5],
  ['Bagel', 105, 264, 10.6, 52.4, 1.3],
  ['Tortilla wrap', 48, 306, 8.2, 49.4, 8],
  ['Couscous, cooked', 150, 112, 3.8, 23.2, 0.2],
  ['Quinoa, cooked', 150, 120, 4.4, 21.3, 1.9],
  ['Rice cake', 9, 387, 8.2, 81.5, 2.8],
  ['Egg noodles, cooked', 150, 138, 4.5, 25.2, 2.1],
  // Eggs, meat, fish and other protein
  ['Egg', 50, 143, 12.6, 0.7, 9.5],
  ['Fried egg', 46, 196, 13.6, 0.8, 14.8],
  ['Egg white', 33, 52, 10.9, 0.7, 0.2],
  ['Chicken breast, cooked', 100, 165, 31, 0, 3.6],
  ['Chicken breast, raw', 100, 120, 22.5, 0, 2.6],
  ['Chicken thigh, cooked', 100, 179, 24.8, 0, 8.2],
  ['Turkey breast, cooked', 100, 147, 30.1, 0, 2.1],
  ['Beef mince, 5% fat, raw', 100, 137, 21.4, 0, 5],
  ['Beef mince, 20% fat, raw', 100, 254, 17.2, 0, 20],
  ['Sirloin steak, cooked', 100, 187, 29.5, 0, 6.7],
  ['Ham', 28, 164, 16.6, 3.6, 8.8],
  ['Salmon, cooked', 100, 206, 22.1, 0, 12.4],
  ['Tuna, canned in water', 100, 86, 19.4, 0, 1],
  ['Cod, cooked', 100, 105, 22.8, 0, 0.9],
  ['Prawns, cooked', 100, 99, 24, 0.2, 0.3],
  ['Tofu, firm', 100, 78, 9, 2.9, 4.2],
  ['Whey protein powder', 30, 359, 58.1, 29.1, 1.2],
  // Beans and pulses
  ['Lentils, cooked', 100, 116, 9, 20.1, 0.4],
  ['Chickpeas, canned', 100, 138, 7, 22.9, 2.5],
  ['Baked beans', 200, 94, 4.8, 21.1, 0.4],
  ['Kidney beans, canned', 80, 124, 8, 21.5, 1.1],
  ['Hummus', 30, 237, 7.8, 15, 17.8],
  // Dairy
  ['Milk, whole', 200, 61, 3.2, 4.8, 3.3],
  ['Milk, 2% fat', 200, 50, 3.3, 4.8, 2],
  ['Milk, skimmed', 200, 34, 3.4, 5, 0.1],
  ['Greek yogurt, fat-free', 170, 59, 10.2, 3.6, 0.4],
  ['Greek yogurt, whole milk', 170, 97, 9, 4, 5],
  ['Natural yogurt', 125, 61, 3.5, 4.7, 3.3],
  ['Cheddar', 30, 403, 22.9, 3.4, 33.3],
  ['Mozzarella', 30, 299, 22.2, 2.4, 22.1],
  ['Cottage cheese', 100, 81, 10.5, 4.8, 2.3],
  ['Feta', 30, 265, 14.2, 3.9, 21.5],
  ['Butter', 10, 717, 0.9, 0.1, 81.1],
  // Nuts, oils and sweet things
  ['Almonds', 30, 579, 21.2, 21.6, 49.9],
  ['Walnuts', 30, 654, 15.2, 13.7, 65.2],
  ['Cashews', 30, 553, 18.2, 30.2, 43.9],
  ['Peanuts, dry roasted', 30, 587, 24.4, 21.3, 49.7],
  ['Peanut butter', 16, 598, 22.2, 22.3, 51.4],
  ['Olive oil', 14, 884, 0, 0, 100],
  ['Chia seeds', 15, 486, 16.5, 42.1, 30.7],
  ['Dark chocolate, 70-85%', 20, 598, 7.8, 45.9, 42.6],
  ['Honey', 21, 304, 0.3, 82.4, 0],
  ['Orange juice', 200, 49, 0.7, 11.5, 0.1],
];

export const COMMON_FOODS = ROWS.map(([english, grams, kcal, proteinG, carbsG, fatG]) => ({
  name: t(`foods.${keyOf(english)}`),
  grams,
  kcal,
  proteinG,
  carbsG,
  fatG,
}));

// By its name in ROWS
export const popularFood = (english) => COMMON_FOODS[ROWS.findIndex(([name]) => name === english)];

// The US name for foods the library only has under that one
export const US_NAMES = {
  aubergine: 'eggplant',
  beetroot: 'beets',
  capsicum: 'peppers',
  chilli: 'chili',
  coriander: 'cilantro',
  courgette: 'zucchini',
  lasagne: 'lasagna',
  mince: 'ground',
  porridge: 'oatmeal',
  prawn: 'shrimp',
  rockmelon: 'cantaloupe',
  wholemeal: 'whole',
  yoghurt: 'yogurt',
};

const wordsOf = (text) => text.toLowerCase().split(/[^\p{L}\p{N}%]+/u);

// foods.json, ready to search: 11,000 more foods, each [name, kcal, protein g, carbs g, fat g] per 100 g.
// USDA's FoodData Central again: the Survey Foods (October 2024) and SR Legacy (April 2018), public
// domain, without baby food, near-copies ("NS as to fat content") and names too long for the form
export function toLibrary(rows) {
  const popular = new Set(ROWS.map(([english]) => english.toLowerCase()));
  return rows
    .filter(([name]) => !popular.has(name.toLowerCase()))
    .map(([name, kcal, proteinG, carbsG, fatG]) => ({
      name,
      grams: 100,
      kcal,
      proteinG,
      carbsG,
      fatG,
      words: wordsOf(name),
    }))
    .sort((a, b) => a.name.length - b.name.length);
}

// Found by their English name too, whatever language the app is in
const POPULAR = COMMON_FOODS.map((f, i) => ({
  ...f,
  words: [...new Set(wordsOf(`${f.name} ${ROWS[i][0]}`))],
}));

// The foods for what's typed: { foods: the first 5, total }. A food matches when each typed word starts
// one of its words, in any order: "breast chick" finds the chicken breasts, "eggs" finds Egg. The name
// itself comes first, then popular foods, then `library` (toLibrary) with the plainest names on top.
// Nothing for one letter, so the list doesn't jump about on the first key
export function searchFoods(text, library = []) {
  const typed = text.trim().toLowerCase();
  if (typed.length < 2) return { foods: [], total: 0 };
  const one = (word) => word.replace(/(..)s$/, '$1');
  const wanted = wordsOf(typed)
    .filter(Boolean)
    .map((word) => [
      one(word),
      ...Object.keys(US_NAMES)
        .filter((uk) => word.length > 3 && uk.startsWith(one(word)))
        .map((uk) => US_NAMES[uk]),
    ]);
  if (wanted.length === 0) return { foods: [], total: 0 };
  const rank = (f) => {
    const name = f.name.toLowerCase();
    return name === typed || name === one(typed) ? 0 : name.startsWith(one(typed)) ? 1 : 2;
  };
  const found = (list) =>
    list
      .filter((f) => wanted.every((ways) => f.words.some((w) => ways.some((s) => w.startsWith(s)))))
      .map((f) => [rank(f), f])
      .sort((a, b) => a[0] - b[0]);
  const all = [...found(POPULAR), ...found(library)].sort((a, b) => !!a[0] - !!b[0]);
  return { foods: all.slice(0, 5).map(([, f]) => f), total: all.length };
}
