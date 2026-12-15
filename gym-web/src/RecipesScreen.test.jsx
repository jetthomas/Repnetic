import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { expect, test, vi } from 'vitest';
import { addFood, createRecipe, deleteRecipe, getRecipes, updateRecipe } from './api';
import { RECIPES, serving } from './recipes';
import RecipesScreen from './RecipesScreen';
import { dayKey } from './week';

vi.mock('./api', () => ({
  addFood: vi.fn(() => Promise.resolve()),
  getRecipes: vi.fn(() => Promise.resolve([])),
  createRecipe: vi.fn(() => Promise.resolve()),
  updateRecipe: vi.fn(() => Promise.resolve()),
  deleteRecipe: vi.fn(() => Promise.resolve()),
  // The Add food sheet, which picks a recipe's ingredients
  getRecentFood: vi.fn(() => Promise.resolve([])),
  getSavedMeals: vi.fn(() => Promise.resolve([])),
}));

// A login token for member 7: its middle part is read for who they are (foodCache.js)
const token = `x.${btoa(JSON.stringify({ sub: '7' }))}.y`;
const type = (label, value) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
const tap = (name) => fireEvent.click(screen.getByRole('button', { name }));

const shake = {
  id: 5,
  name: 'Shake',
  servings: 1,
  method: '',
  foods: [{ name: 'Whey', kcal: 120, proteinG: 24, carbsG: 3, fatG: 1 }],
};

test('without Plus, recipes are locked, and none are asked for', () => {
  render(<RecipesScreen token={token} plus={false} />);
  expect(screen.getByText('Recipes is part of BarMetric Plus.')).toBeTruthy();
  expect(screen.queryByRole('button', { name: /Chicken pasta/ })).toBeNull();
  expect(screen.queryByRole('button', { name: 'New recipe' })).toBeNull();
  expect(getRecipes).not.toHaveBeenCalled();
});

// A reload, before the profile says which: neither locked nor loaded, just held in place
test('while the plan is unknown, no lock flashes and nothing is asked for', () => {
  render(<RecipesScreen token={token} />);
  expect(screen.queryByText('Upgrade to Plus')).toBeNull();
  expect(screen.getByRole('button', { name: 'New recipe' }).disabled).toBe(true);
  expect(getRecipes).not.toHaveBeenCalled();
});

test('a recipe shows its method, and logs the servings eaten to today as one food', async () => {
  render(<RecipesScreen token={token} plus />);
  fireEvent.click(screen.getByRole('button', { name: /^Chicken pasta/ }));
  const dialog = screen.getByRole('dialog', { name: 'Chicken pasta' });
  expect(dialog.textContent).toContain('Makes 2 servings');
  expect(dialog.textContent).toContain('Chicken breast, cooked (300 g)');
  expect(dialog.textContent).toContain('toss with the pasta');
  // Its own meal unless another is picked
  expect(screen.getByLabelText('Meal').value).toBe('dinner');
  type('Meal', 'lunch');
  type('Servings eaten', '1.25');
  type('Servings eaten', '1.255');
  expect(screen.getByLabelText('Servings eaten').value, 'up to 2 places').toBe('1.25');
  type('Servings eaten', '1.5');
  tap('Log to today');
  await waitFor(() =>
    expect(screen.getByRole('status').textContent).toBe(
      'Chicken pasta (1.5 servings) logged to lunch today.',
    ),
  );
  const recipe = RECIPES.find((r) => r.name === 'Chicken pasta');
  expect(addFood).toHaveBeenCalledWith(token, {
    date: dayKey(new Date()),
    meal: 'lunch',
    ...serving(recipe, 1.5),
  });
  expect(screen.queryByRole('dialog')).toBeNull();
});

test('a ready-made recipe is copied to change, and saved as your own', async () => {
  render(<RecipesScreen token={token} plus />);
  await screen.findByText(/^None yet/);
  fireEvent.click(screen.getByRole('button', { name: /^Turkey and hummus wrap/ }));
  tap('Copy and edit');
  expect(screen.getByRole('heading', { name: 'New recipe' })).toBeTruthy();
  expect(screen.getByLabelText('Name').value).toBe('Turkey and hummus wrap');
  type('Name', 'Turkey wrap');
  type('Servings it makes', '2');
  tap('Remove Hummus (30 g)');
  // An ingredient typed into the Add food sheet comes back here, not into the food log
  tap('+ Add ingredient');
  const sheet = screen.getByRole('dialog', { name: 'Add ingredient' });
  type('Food', 'Mustard');
  type('Calories', '10');
  fireEvent.click(within(sheet).getByRole('button', { name: 'Add' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(screen.getByText('Mustard')).toBeTruthy();
  tap('Save recipe');
  await waitFor(() => expect(screen.getByRole('status').textContent).toBe('Saved to My recipes.'));
  const wrap = RECIPES.find((r) => r.name === 'Turkey and hummus wrap');
  expect(createRecipe).toHaveBeenCalledWith(token, {
    name: 'Turkey wrap',
    servings: 2,
    method: wrap.method,
    foods: [
      ...wrap.foods.filter((f) => f.name !== 'Hummus (30 g)'),
      { name: 'Mustard', kcal: 10, proteinG: 0, carbsG: 0, fatG: 0 },
    ],
  });
  expect(addFood).not.toHaveBeenCalled();
  // The reload starts in an effect after the render that shows the message, so it can lag behind it
  await waitFor(() => expect(getRecipes, 'My recipes loads again').toHaveBeenCalledTimes(2));
});

test('your own recipe is changed in place, or deleted after asking', async () => {
  getRecipes.mockResolvedValue([shake]);
  render(<RecipesScreen token={token} plus />);
  fireEvent.click(await screen.findByRole('button', { name: /^Shake/ }));
  // No method written, so no Method heading
  expect(screen.queryByRole('heading', { name: 'Method' })).toBeNull();
  // It has no meal of its own: it logs to the one the list shows
  expect(screen.getByLabelText('Meal').value).toBe('breakfast');
  tap('Log to today');
  await waitFor(() => expect(addFood).toHaveBeenCalled());
  expect(addFood.mock.calls[0][1].meal).toBe('breakfast');
  fireEvent.click(screen.getByRole('button', { name: /^Shake/ }));
  tap('Edit');
  type('Servings it makes', '3');
  tap('Save changes');
  await waitFor(() => expect(screen.getByRole('status').textContent).toBe('Recipe saved.'));
  expect(updateRecipe).toHaveBeenCalledWith(token, 5, {
    name: 'Shake',
    servings: 3,
    method: '',
    foods: shake.foods,
  });

  // Once My recipes has loaded again
  fireEvent.click(await screen.findByRole('button', { name: /^Shake/ }));
  tap('Edit');
  tap('Delete recipe');
  expect(deleteRecipe, 'it asks first').not.toHaveBeenCalled();
  fireEvent.click(
    within(screen.getByRole('dialog', { name: 'Delete Shake?' })).getByRole('button', {
      name: 'Delete',
    }),
  );
  await waitFor(() => expect(screen.getByRole('status').textContent).toBe('Shake deleted.'));
  expect(deleteRecipe).toHaveBeenCalledWith(token, 5);
});

test('one switch at the top hides every ready-made recipe, and it stays off on this phone', () => {
  const { unmount } = render(<RecipesScreen token={token} plus />);
  const toggle = () => screen.getByRole('switch', { name: 'Show the high-protein recipes' });
  expect(toggle().checked).toBe(true);
  expect(screen.getByText('Show').control, 'a label you can see').toBe(toggle());
  fireEvent.click(toggle());
  expect(screen.queryByRole('button', { name: /^Chicken pasta/ })).toBeNull();
  expect(screen.getByText(/^Hidden here and in Add food/)).toBeTruthy();
  unmount();

  render(<RecipesScreen token={token} plus />);
  expect(toggle().checked, 'still off').toBe(false);
  expect(screen.queryByRole('button', { name: /^Chicken pasta/ })).toBeNull();
  fireEvent.click(toggle());
  expect(screen.getByRole('button', { name: /^Chicken pasta/ })).toBeTruthy();
});

test('without Plus there is no switch, only the lock', () => {
  render(<RecipesScreen token={token} plus={false} />);
  expect(screen.queryByRole('switch')).toBeNull();
});

test('servings that come to more than one logged food holds are stopped before they are sent', async () => {
  const gainer = { name: 'Gainer', kcal: 4000, proteinG: 100, carbsG: 1100, fatG: 20 };
  getRecipes.mockResolvedValueOnce([{ ...shake, foods: [gainer] }]);
  render(<RecipesScreen token={token} plus />);
  fireEvent.click(await screen.findByRole('button', { name: /^Shake/ }));
  const over = "That's over 10,000 kcal or 2,000 g of a macro. Log fewer.";
  type('Servings eaten', '3');
  tap('Log to today');
  expect(screen.getByText(over), '12,000 kcal').toBeTruthy();
  type('Servings eaten', '2');
  tap('Log to today');
  expect(screen.getByText(over), '2,200 g of carbs').toBeTruthy();
  expect(addFood).not.toHaveBeenCalled();
  type('Servings eaten', '1.5');
  tap('Log to today');
  await waitFor(() => expect(addFood).toHaveBeenCalled());
});

test('a log that finishes after another recipe is opened leaves that one open', async () => {
  let logged;
  addFood.mockReturnValueOnce(new Promise((r) => (logged = r)));
  render(<RecipesScreen token={token} plus />);
  fireEvent.click(screen.getByRole('button', { name: /^Chicken pasta/ }));
  tap('Log to today');
  tap('Close');
  fireEvent.click(screen.getByRole('button', { name: /^Turkey and hummus wrap/ }));
  await act(async () => logged());
  expect(screen.getByRole('dialog', { name: 'Turkey and hummus wrap' })).toBeTruthy();
  expect(screen.getByRole('status').textContent).toBe(
    'Chicken pasta (1 serving) logged to dinner today.',
  );
});

test('a delete that finishes after another recipe is opened to edit leaves that one open', async () => {
  let deleted;
  deleteRecipe.mockReturnValueOnce(new Promise((r) => (deleted = r)));
  getRecipes.mockResolvedValueOnce([shake]);
  render(<RecipesScreen token={token} plus />);
  fireEvent.click(await screen.findByRole('button', { name: /^Shake/ }));
  tap('Edit');
  tap('Delete recipe');
  fireEvent.click(
    within(screen.getByRole('dialog', { name: 'Delete Shake?' })).getByRole('button', {
      name: 'Delete',
    }),
  );
  expect(screen.getByRole('status').textContent, 'said at once').toBe('Shake deleted.');
  tap('New recipe');
  await act(async () => deleted());
  expect(screen.getByRole('heading', { name: 'New recipe' })).toBeTruthy();
});

test('a deleted recipe goes at once, and one that fails to delete comes back saying why', async () => {
  let fail;
  deleteRecipe.mockReturnValueOnce(new Promise((_, reject) => (fail = reject)));
  getRecipes.mockResolvedValueOnce([shake]);
  render(<RecipesScreen token={token} plus />);
  fireEvent.click(await screen.findByRole('button', { name: /^Shake/ }));
  tap('Edit');
  tap('Delete recipe');
  fireEvent.click(
    within(screen.getByRole('dialog', { name: 'Delete Shake?' })).getByRole('button', {
      name: 'Delete',
    }),
  );
  expect(screen.queryByRole('button', { name: /^Shake/ })).toBeNull();
  await act(async () => fail(new Error("Couldn't connect.")));
  expect(screen.getByRole('button', { name: /^Shake/ })).toBeTruthy();
  expect(screen.getByRole('alert').textContent).toBe("Couldn't connect.");
});

test('after a change, My recipes has nothing to open until it has loaded again', async () => {
  getRecipes.mockResolvedValueOnce([shake]);
  render(<RecipesScreen token={token} plus />);
  fireEvent.click(await screen.findByRole('button', { name: /^Shake/ }));
  tap('Edit');
  let reloaded;
  getRecipes.mockReturnValueOnce(new Promise((r) => (reloaded = r)));
  type('Servings it makes', '3');
  tap('Save changes');
  await screen.findByText('Recipe saved.');
  expect(screen.queryByRole('button', { name: /^Shake/ }), 'not as it was').toBeNull();
  await act(async () => reloaded([{ ...shake, servings: 3 }]));
  fireEvent.click(screen.getByRole('button', { name: /^Shake/ }));
  expect(screen.getByRole('dialog', { name: 'Shake' }).textContent).toContain('Makes 3 servings');
});

test("a failed delete doesn't put the recipe back twice when My recipes has loaded again since", async () => {
  const bar = { ...shake, id: 6, name: 'Bar' };
  getRecipes.mockResolvedValueOnce([shake, bar]);
  let fail;
  deleteRecipe.mockReturnValueOnce(new Promise((_, reject) => (fail = reject)));
  render(<RecipesScreen token={token} plus />);
  fireEvent.click(await screen.findByRole('button', { name: /^Shake/ }));
  tap('Edit');
  tap('Delete recipe');
  fireEvent.click(
    within(screen.getByRole('dialog', { name: 'Delete Shake?' })).getByRole('button', {
      name: 'Delete',
    }),
  );
  // Bar changed meanwhile: My recipes loads again, Shake still in it
  getRecipes.mockResolvedValueOnce([shake, bar]);
  fireEvent.click(screen.getByRole('button', { name: /^Bar/ }));
  tap('Edit');
  type('Servings it makes', '3');
  tap('Save changes');
  await screen.findByRole('button', { name: /^Shake/ });
  await act(async () => fail(new Error("Couldn't connect.")));
  expect(screen.getAllByRole('button', { name: /^Shake/ })).toHaveLength(1);
});
