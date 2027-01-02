import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { expect, test, vi } from 'vitest';
import {
  addFood,
  addFoods,
  deleteSavedMeal,
  getRecentFood,
  getRecipes,
  getSavedMeals,
  lookupBarcode,
  saveMeal,
} from './api';
import { RECIPES, serving, showReadyMade, showRecipes } from './recipes';
import FoodSheet from './FoodSheet';

vi.mock('./api', () => ({
  getRecentFood: vi.fn(() => Promise.resolve([])),
  getSavedMeals: vi.fn(() => Promise.resolve([])),
  getRecipes: vi.fn(() => Promise.resolve([])),
  addFood: vi.fn(() => Promise.resolve()),
  addFoods: vi.fn(() => Promise.resolve()),
  saveMeal: vi.fn(() => Promise.resolve({ id: 1 })),
  deleteSavedMeal: vi.fn(),
  lookupBarcode: vi.fn(),
}));

// The camera is BarcodeScanner.test.jsx's: here a stand-in that "reads" a barcode when tapped and
// shows what FoodSheet answered (false = no match)
vi.mock('./BarcodeScanner', async () => {
  const { useState } = await import('react');
  return {
    default: function Scanner({ onCode, onClose }) {
      const [answer, setAnswer] = useState('');
      return (
        <div role="dialog" aria-label="Scan a barcode">
          <button
            type="button"
            onClick={async () => setAnswer(String(await onCode('5000112637922')))}
          >
            Read
          </button>
          <button type="button" onClick={onClose}>
            Close the scanner
          </button>
          <output>{answer}</output>
        </div>
      );
    },
  };
});

// A login token for member 7: its middle part is read for who they are (foodCache.js)
const token = `x.${btoa(JSON.stringify({ sub: '7' }))}.y`;
const type = (label, value) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
const value = (label) => screen.getByLabelText(label).value;

test('macros take decimals, with a comma too, and fill in whole calories', async () => {
  const onAdded = vi.fn();
  render(
    <FoodSheet token={token} date="2026-11-30" meal="lunch" onAdded={onAdded} onClose={vi.fn()} />,
  );
  type('Food', 'Yoghurt');
  type('Protein (g)', '2,5');
  expect(value('Protein (g)')).toBe('2.5');
  type('Carbs (g)', '10.25');
  type('Fat (g)', '.');
  expect(value('Fat (g)')).toBe('', 'a lone point is not a number');
  // 4 × 2.5 + 4 × 10.25 = 51
  expect(value('Calories')).toBe('51');
  type('Fat (g)', '0.5');
  expect(value('Calories')).toBe('56', '51 + 9 × 0.5 = 55.5, rounded');
  fireEvent.click(screen.getByRole('button', { name: 'Add' }));
  await waitFor(() => expect(onAdded).toHaveBeenCalled());
  expect(getRecentFood, 'Recent is only foods logged to lunch').toHaveBeenCalledWith(
    token,
    'lunch',
  );
  expect(addFood).toHaveBeenCalledWith(token, {
    date: '2026-11-30',
    meal: 'lunch',
    name: 'Yoghurt',
    kcal: 56,
    proteinG: 2.5,
    carbsG: 10.25,
    fatG: 0.5,
  });
});

// Offline mode: the member who stayed logged in, with Recent and My foods from the last download
test('offline (no token), a food waits on the phone, and what needs the server is left out', async () => {
  localStorage.setItem('user-id', '7');
  const oats = { name: 'Oats', kcal: 300, proteinG: 10, carbsG: 50, fatG: 5 };
  const milk = { name: 'Milk', kcal: 120, proteinG: 8, carbsG: 12, fatG: 4 };
  localStorage.setItem('recent-food-lunch-7', JSON.stringify([oats]));
  localStorage.setItem(
    'saved-meals-7',
    JSON.stringify([{ id: 1, name: 'Oats, Milk', foods: [oats, milk] }]),
  );
  const onAdded = vi.fn();
  render(<FoodSheet date="2026-12-11" meal="lunch" plus onAdded={onAdded} onClose={vi.fn()} />);
  fireEvent.click(await screen.findByRole('button', { name: /^Oats/ }));
  await waitFor(() => expect(onAdded).toHaveBeenCalledTimes(1));
  fireEvent.click(screen.getByRole('button', { name: 'Add Oats, Milk' }));
  await waitFor(() => expect(onAdded).toHaveBeenCalledTimes(2));

  expect(addFood).not.toHaveBeenCalled();
  expect(getSavedMeals).not.toHaveBeenCalled();
  const day = { date: '2026-12-11', meal: 'lunch' };
  expect(JSON.parse(localStorage.getItem('outbox')).map((i) => [i.userId, i.food])).toEqual([
    ['7', { ...day, ...oats, clientId: expect.any(String) }],
    ['7', { ...day, ...oats, clientId: expect.any(String) }],
    ['7', { ...day, ...milk, clientId: expect.any(String) }],
  ]);
  expect(screen.queryByRole('button', { name: 'Scan a barcode' })).toBeNull();
  expect(screen.queryByLabelText('Save to My foods')).toBeNull();
  expect(screen.queryByRole('button', { name: /^Remove/ })).toBeNull();
});

test('calories typed by hand stay put, and take whole numbers only', () => {
  render(
    <FoodSheet token={token} date="2026-11-30" meal="lunch" onAdded={vi.fn()} onClose={vi.fn()} />,
  );
  type('Calories', '300');
  type('Calories', '300.5');
  expect(value('Calories')).toBe('300');
  type('Protein (g)', '20');
  expect(value('Calories')).toBe('300');
});

test('editing a food shows its exact grams', () => {
  const food = {
    id: 9,
    name: 'Oats',
    meal: 'breakfast',
    kcal: 150,
    proteinG: 5.5,
    carbsG: 27,
    fatG: 2.75,
  };
  render(
    <FoodSheet token={token} date="2026-11-30" food={food} onAdded={vi.fn()} onClose={vi.fn()} />,
  );
  expect([value('Protein (g)'), value('Carbs (g)'), value('Fat (g)')]).toEqual([
    '5.5',
    '27',
    '2.75',
  ]);
});

test('typing a popular food suggests it, and a tap fills in its usual portion', async () => {
  const onAdded = vi.fn();
  render(
    <FoodSheet token={token} date="2026-11-30" meal="lunch" onAdded={onAdded} onClose={vi.fn()} />,
  );
  type('Food', 'ban');
  fireEvent.click(screen.getByRole('button', { name: /^Banana ?105 kcal in 118 g$/ }));
  expect(value('Food')).toBe('Banana (118 g)');
  expect(value('Grams eaten')).toBe('118');
  // 118 g at 89 kcal, 1.1 g protein, 22.8 g carbs and 0.3 g fat per 100 g, rounded as a scan is
  expect([value('Calories'), value('Protein (g)'), value('Carbs (g)'), value('Fat (g)')]).toEqual([
    '105',
    '1',
    '27',
    '0',
  ]);
  expect(screen.queryByRole('button', { name: /^Banana/ }), 'the list has gone').toBeNull();
  type('Grams eaten', '236');
  expect(value('Calories')).toBe('210');
  fireEvent.click(screen.getByRole('button', { name: 'Add' }));
  await waitFor(() => expect(onAdded).toHaveBeenCalled());
  expect(addFood).toHaveBeenCalledWith(token, {
    date: '2026-11-30',
    meal: 'lunch',
    name: 'Banana (236 g)',
    kcal: 210,
    proteinG: 3,
    carbsG: 54,
    fatG: 1,
  });
});

test('the food library finds dishes in 100 g, says how many more there are, and says when it has none', async () => {
  render(
    <FoodSheet token={token} date="2026-11-30" meal="lunch" onAdded={vi.fn()} onClose={vi.fn()} />,
  );
  type('Food', 'lasagne');
  fireEvent.click(
    await screen.findByRole('button', { name: /^Lasagna with meat ?139 kcal in 100 g$/ }),
  );
  expect(value('Food')).toBe('Lasagna with meat (100 g)');
  type('Grams eaten', '300');
  expect(value('Calories')).toBe('417');
  type('Food', 'pizza');
  expect(screen.getByText(/^Showing 5 of \d+\. Keep typing to narrow it down\.$/)).toBeTruthy();
});

test('a food nobody has heard of says how to keep it for next time', async () => {
  render(
    <FoodSheet token={token} date="2026-11-30" meal="lunch" onAdded={vi.fn()} onClose={vi.fn()} />,
  );
  type('Food', 'qwerty stew');
  expect(await screen.findByText('No “qwerty stew” found')).toBeTruthy();
  expect(screen.getByText(/tick Save to My foods/)).toBeTruthy();
});

test('a food typed by hand is left alone: nothing fills in without a tap', () => {
  render(
    <FoodSheet token={token} date="2026-11-30" meal="lunch" onAdded={vi.fn()} onClose={vi.fn()} />,
  );
  type('Food', 'Apple');
  expect(value('Calories')).toBe('');
  type('Food', 'Apple pie');
  expect(value('Calories')).toBe('');
  expect(screen.queryByRole('button', { name: /^Apple/ })).toBeNull();
});

test('a pick from the keyboard moves focus on to its grams; a tap leaves the phone keyboard down', () => {
  render(
    <FoodSheet token={token} date="2026-11-30" meal="lunch" onAdded={vi.fn()} onClose={vi.fn()} />,
  );
  const grams = () => screen.getByLabelText('Grams eaten');
  type('Food', 'egg');
  fireEvent.click(screen.getByRole('button', { name: /^Egg ?\d+ kcal in 50 g/ }), { detail: 1 });
  expect(document.activeElement).not.toBe(grams());
  type('Food', 'egg');
  // A click from the keyboard (Enter or Space) has no pointer presses: detail 0
  fireEvent.click(screen.getByRole('button', { name: /^Egg ?\d+ kcal in 50 g/ }), { detail: 0 });
  expect(document.activeElement).toBe(grams());
});

test('Add stops on too many calories, and on a blank name, and says why', () => {
  addFood.mockClear();
  render(
    <FoodSheet token={token} date="2026-11-30" meal="lunch" onAdded={vi.fn()} onClose={vi.fn()} />,
  );
  type('Calories', '20000');
  fireEvent.click(screen.getByRole('button', { name: 'Add' }));
  expect(screen.getByText('Calories must be 0 to 10,000.')).toBeTruthy();
  expect(screen.getByText('Enter a name for the food.')).toBeTruthy();
  expect(addFood).not.toHaveBeenCalled();
});

test('picking a recipe ingredient hands the foods back, a saved meal as all of its, and logs nothing', async () => {
  const oats = { name: 'Oats', kcal: 150, proteinG: 5, carbsG: 27, fatG: 3 };
  const milk = { name: 'Milk', kcal: 100, proteinG: 7, carbsG: 10, fatG: 4 };
  getSavedMeals.mockResolvedValueOnce([{ id: 1, name: 'Oats, Milk', foods: [oats, milk] }]);
  const onPick = vi.fn();
  render(<FoodSheet token={token} onPick={onPick} onClose={vi.fn()} />);
  expect(screen.getByRole('heading', { name: 'Add ingredient' })).toBeTruthy();
  fireEvent.click(await screen.findByRole('button', { name: 'Add Oats, Milk' }));
  expect(onPick).toHaveBeenLastCalledWith([oats, milk]);
  type('Food', 'Honey drizzle');
  type('Calories', '30');
  fireEvent.click(screen.getByRole('button', { name: 'Add' }));
  await waitFor(() =>
    expect(onPick).toHaveBeenLastCalledWith([
      { name: 'Honey drizzle', kcal: 30, proteinG: 0, carbsG: 0, fatG: 0 },
    ]),
  );
  expect(addFood).not.toHaveBeenCalled();
});

test("Plus: recipes log a serving to the meal, the member's own first, then this meal's ready-made ones", async () => {
  showRecipes(true);
  const shake = {
    id: 5,
    name: 'Shake',
    servings: 2,
    method: '',
    foods: [{ name: 'Whey', kcal: 240, proteinG: 48, carbsG: 6, fatG: 2 }],
  };
  getRecipes.mockResolvedValue([shake]);
  const onAdded = vi.fn();
  const { unmount } = render(
    <FoodSheet
      token={token}
      plus
      date="2026-11-30"
      meal="lunch"
      onAdded={onAdded}
      onClose={vi.fn()}
    />,
  );
  const adds = async () =>
    (await screen.findAllByRole('button', { name: /^Add a serving of / })).map((b) =>
      b.getAttribute('aria-label').replace('Add a serving of ', ''),
    );
  await waitFor(async () => expect((await adds())[0]).toBe('Shake'));
  expect(await adds()).toEqual([
    'Shake',
    ...RECIPES.filter((r) => r.meal === 'lunch').map((r) => r.name),
  ]);
  fireEvent.click(screen.getByRole('button', { name: 'Add a serving of Shake' }));
  await waitFor(() => expect(onAdded).toHaveBeenCalled());
  expect(addFood).toHaveBeenCalledWith(token, {
    date: '2026-11-30',
    meal: 'lunch',
    ...serving(shake),
  });
  unmount();

  // The Recipes page's switch turns the ready-made ones off here too
  showReadyMade(false);
  render(<FoodSheet token={token} plus date="2026-11-30" meal="lunch" onClose={vi.fn()} />);
  await waitFor(async () => expect(await adds()).toEqual(['Shake']));
});

test('no recipes without Plus, while editing a food, or while picking ingredients', () => {
  showRecipes(true);
  const food = {
    id: 9,
    name: 'Oats',
    meal: 'breakfast',
    kcal: 150,
    proteinG: 5,
    carbsG: 27,
    fatG: 3,
  };
  for (const props of [{ plus: false }, { plus: true, food }, { plus: true, onPick: vi.fn() }]) {
    const { unmount } = render(
      <FoodSheet token={token} date="2026-11-30" meal="lunch" onClose={vi.fn()} {...props} />,
    );
    expect(screen.queryByRole('heading', { name: 'Recipes' })).toBeNull();
    unmount();
  }
  expect(getRecipes).not.toHaveBeenCalled();
});

test("no recipes in Add food until they're switched on in Account, not even fetched", () => {
  localStorage.removeItem('show-recipes');
  render(<FoodSheet token={token} plus date="2026-11-30" meal="lunch" onClose={vi.fn()} />);
  expect(screen.queryByRole('heading', { name: 'Recipes' })).toBeNull();
  expect(getRecipes).not.toHaveBeenCalled();
});

test('a meal removed from My foods goes at once, and comes back saying why if the delete fails', async () => {
  let fail;
  deleteSavedMeal.mockReturnValueOnce(new Promise((_, reject) => (fail = reject)));
  const oats = { name: 'Oats', kcal: 150, proteinG: 5, carbsG: 27, fatG: 3 };
  getSavedMeals.mockResolvedValueOnce([{ id: 1, name: 'Oats', foods: [oats] }]);
  render(<FoodSheet token={token} date="2026-12-08" meal="breakfast" onClose={vi.fn()} />);
  fireEvent.click(await screen.findByRole('button', { name: 'Remove Oats from My foods' }));
  expect(screen.queryByRole('button', { name: 'Add Oats' })).toBeNull();
  await act(async () => fail(new Error("Couldn't connect.")));
  expect(screen.getByRole('button', { name: 'Add Oats' })).toBeTruthy();
  expect(screen.getByText("Couldn't connect.")).toBeTruthy();
});

test('the scan button beside Food opens the scanner; a packet it finds fills the form at 100 g', async () => {
  lookupBarcode.mockResolvedValueOnce({
    name: 'Oat granola',
    kcal: 403,
    proteinG: 9.6,
    carbsG: 62,
    fatG: 13,
  });
  render(<FoodSheet token={token} plus date="2026-11-30" meal="lunch" onClose={vi.fn()} />);
  fireEvent.click(screen.getByRole('button', { name: 'Scan a barcode' }));
  fireEvent.click(screen.getByRole('button', { name: 'Read' }));
  await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Scan a barcode' })).toBeNull());
  expect(lookupBarcode).toHaveBeenCalledWith(token, '5000112637922');
  expect(value('Food')).toBe('Oat granola (100 g)');
  expect(value('Grams eaten')).toBe('100');
  expect(document.activeElement).toBe(screen.getByLabelText('Grams eaten'));
  expect(value('Calories')).toBe('403');
});

test('a barcode with no match keeps the scanner open to say so; any other failure closes it and says why', async () => {
  const fail = (status, message) => Object.assign(new Error(message), { status });
  lookupBarcode.mockRejectedValueOnce(fail(404, "We couldn't find that food. Type it in instead."));
  render(<FoodSheet token={token} plus date="2026-11-30" meal="lunch" onClose={vi.fn()} />);
  fireEvent.click(screen.getByRole('button', { name: 'Scan a barcode' }));
  fireEvent.click(screen.getByRole('button', { name: 'Read' }));
  // The scanner's own answer, not the Servings count (also a status)
  const scanner = screen.getByRole('dialog', { name: 'Scan a barcode' });
  expect((await within(scanner).findByRole('status')).textContent).toBe('false');
  expect(screen.queryByRole('alert')).toBeNull();

  lookupBarcode.mockRejectedValueOnce(fail(429, 'Too many scans. Wait a minute and try again.'));
  fireEvent.click(screen.getByRole('button', { name: 'Read' }));
  expect((await screen.findByRole('alert')).textContent).toBe(
    'Too many scans. Wait a minute and try again.',
  );
  expect(screen.queryByRole('dialog', { name: 'Scan a barcode' })).toBeNull();
});

test('free members: the scan button is locked and says how to get it', () => {
  render(<FoodSheet token={token} date="2026-11-30" meal="lunch" onClose={vi.fn()} />);
  expect(
    screen.getByRole('button', { name: 'Scan a barcode' }).getAttribute('aria-describedby'),
  ).toBe('scan-tip');
  expect(screen.getByRole('tooltip').textContent).toBe(
    'Subscribe to Repnetic Plus to scan barcodes',
  );
});

// Servings: the boxes show the totals, and Add logs them as one entry named for how many
test('servings multiply the boxes, and Add logs the totals as "× 2"; My foods keeps one', async () => {
  const onAdded = vi.fn();
  render(
    <FoodSheet token={token} date="2026-11-30" meal="lunch" onAdded={onAdded} onClose={vi.fn()} />,
  );
  const fewer = screen.getByRole('button', { name: 'One fewer serving' });
  const more = screen.getByRole('button', { name: 'One more serving' });
  expect(fewer.disabled, 'no fewer than 1').toBe(true);
  type('Food', 'Banana');
  type('Calories', '105');
  type('Protein (g)', '1.3');
  type('Carbs (g)', '27');
  type('Fat (g)', '0.4');
  fireEvent.click(more);
  expect([value('Calories'), value('Protein (g)'), value('Carbs (g)'), value('Fat (g)')]).toEqual([
    '210',
    '2.6',
    '54',
    '0.8',
  ]);
  expect(screen.getByText(/numbers below are for 2 servings/)).toBeTruthy();
  fireEvent.click(screen.getByLabelText('Save to My foods'));
  fireEvent.click(screen.getByRole('button', { name: 'Add 2' }));
  await waitFor(() => expect(onAdded).toHaveBeenCalled());
  expect(addFood).toHaveBeenLastCalledWith(token, {
    date: '2026-11-30',
    meal: 'lunch',
    name: 'Banana × 2',
    kcal: 210,
    proteinG: 2.6,
    carbsG: 54,
    fatG: 0.8,
  });
  expect(saveMeal).toHaveBeenLastCalledWith(token, {
    name: 'Banana',
    foods: [{ name: 'Banana', kcal: 105, proteinG: 1.3, carbsG: 27, fatG: 0.4 }],
  });
});

test('a number typed at 2 servings is for both, and stepping never drifts', () => {
  render(
    <FoodSheet token={token} date="2026-11-30" meal="lunch" onAdded={vi.fn()} onClose={vi.fn()} />,
  );
  const more = screen.getByRole('button', { name: 'One more serving' });
  const fewer = screen.getByRole('button', { name: 'One fewer serving' });
  fireEvent.click(more);
  type('Calories', '301');
  type('Fat (g)', '0.25');
  fireEvent.click(more);
  expect([value('Calories'), value('Fat (g)')]).toEqual(['452', '0.38']);
  fireEvent.click(fewer);
  fireEvent.click(fewer);
  expect([value('Calories'), value('Fat (g)')], 'back to one serving').toEqual(['151', '0.13']);
  fireEvent.click(more);
  expect([value('Calories'), value('Fat (g)')], 'and up again, as typed').toEqual(['301', '0.25']);
  expect(value('Protein (g)'), 'a blank box stays blank').toBe('');
});

test('a popular food at 2 servings shows twice its portion, and its grams are one serving', () => {
  render(
    <FoodSheet token={token} date="2026-11-30" meal="lunch" onAdded={vi.fn()} onClose={vi.fn()} />,
  );
  fireEvent.click(screen.getByRole('button', { name: 'One more serving' }));
  type('Food', 'ban');
  fireEvent.click(screen.getByRole('button', { name: /^Banana ?105 kcal in 118 g$/ }));
  expect(value('Calories')).toBe('210');
  type('Grams eaten', '236');
  expect(value('Calories')).toBe('420');
});

test('at 2 servings a tap on Recent or My foods logs twice as much', async () => {
  const oats = { name: 'Oats', kcal: 300, proteinG: 10, carbsG: 50, fatG: 5 };
  const milk = { name: 'Milk', kcal: 120, proteinG: 8, carbsG: 12, fatG: 4 };
  getRecentFood.mockResolvedValueOnce([oats]);
  getSavedMeals.mockResolvedValueOnce([{ id: 3, name: 'Oats, Milk', foods: [oats, milk] }]);
  const onAdded = vi.fn();
  render(
    <FoodSheet token={token} date="2026-12-16" meal="lunch" onAdded={onAdded} onClose={vi.fn()} />,
  );
  const recent = await screen.findByRole('button', { name: /^Oats/ });
  fireEvent.click(screen.getByRole('button', { name: 'One more serving' }));
  expect(screen.getByText('600 kcal for 2'), 'Recent says what a tap logs').toBeTruthy();
  expect(screen.getByText('840 kcal for 2, in 2 foods'), 'and My foods').toBeTruthy();
  fireEvent.click(recent);
  await waitFor(() => expect(onAdded).toHaveBeenCalledTimes(1));
  const day = { date: '2026-12-16', meal: 'lunch' };
  expect(addFood).toHaveBeenLastCalledWith(token, {
    ...day,
    name: 'Oats × 2',
    kcal: 600,
    proteinG: 20,
    carbsG: 100,
    fatG: 10,
  });
  fireEvent.click(screen.getByRole('button', { name: 'Add Oats, Milk' }));
  await waitFor(() => expect(onAdded).toHaveBeenCalledTimes(2));
  expect(addFoods).toHaveBeenLastCalledWith(token, {
    ...day,
    foods: [
      { name: 'Oats × 2', kcal: 600, proteinG: 20, carbsG: 100, fatG: 10 },
      { name: 'Milk × 2', kcal: 240, proteinG: 16, carbsG: 24, fatG: 8 },
    ],
  });
});

test('no Servings while editing a food: its boxes are what was logged', () => {
  const food = { id: 9, name: 'Oats', kcal: 150, proteinG: 5, carbsG: 27, fatG: 3 };
  render(
    <FoodSheet token={token} date="2026-11-30" food={food} onAdded={vi.fn()} onClose={vi.fn()} />,
  );
  expect(screen.queryByRole('group', { name: 'Servings' })).toBeNull();
});
