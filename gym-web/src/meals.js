// The four meals of a day, as the API stores them and as the screens show them
export const MEALS = [
  ['breakfast', 'Breakfast'],
  ['lunch', 'Lunch'],
  ['dinner', 'Dinner'],
  ['snacks', 'Snacks'],
];

// One field (kcal, proteinG...) added up over a list of logged foods
export const total = (foods, field) => foods.reduce((sum, f) => sum + f[field], 0);

// A scanned food (the API gives it per 100 g) as `grams` of it: what the food form fills in.
// Whole numbers, as the form takes them. The name keeps anything the member typed and says how much:
// "Oats (100 g)" -> "Oats (40 g)"
export function forGrams(per100, grams, name = per100.name) {
  const part = (n) => Math.round((n * grams) / 100);
  return {
    name: `${name.replace(/ \(\d+ g\)$/, '')} (${grams} g)`,
    kcal: part(per100.kcal),
    proteinG: part(per100.proteinG),
    carbsG: part(per100.carbsG),
    fatG: part(per100.fatG),
  };
}

// The three macros, as the API names them and as the screens label them
export const MACROS = [
  ['Protein', 'proteinG'],
  ['Carbs', 'carbsG'],
  ['Fat', 'fatG'],
];

// "Oats, Banana, Milk": a saved meal's name from its foods, as many as fit in the API's 100 characters
export function mealName(foods) {
  let name = foods[0].name;
  for (const f of foods.slice(1)) {
    const next = `${name}, ${f.name}`;
    if (next.length > 100) break;
    name = next;
  }
  return name;
}
