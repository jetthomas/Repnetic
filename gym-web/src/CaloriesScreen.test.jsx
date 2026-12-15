import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { toBlob } from 'html-to-image';
import { expect, test, vi } from 'vitest';
import { addFoods, deleteFood, deleteHealth, getFood, getHealth, saveMeal } from './api';
import CaloriesScreen from './CaloriesScreen';
import NavBar from './NavBar';
import saveFile from './saveFile';
import { dayKey } from './week';

const today = dayKey(new Date());
const food = (id, meal, name) => ({
  id,
  meal,
  name,
  kcal: 200,
  proteinG: 2.5,
  carbsG: 30,
  fatG: 5,
});
vi.mock('./api', () => ({
  getHealth: vi.fn(() => Promise.resolve({ kcalTarget: 2000 })),
  deleteHealth: vi.fn(() => Promise.resolve()),
  getFood: vi.fn(),
  deleteFood: vi.fn(() => Promise.resolve()),
  addFoods: vi.fn(() => Promise.resolve()),
  saveMeal: vi.fn(() => Promise.resolve()),
  getWater: vi.fn((_t, date) => Promise.resolve({ date, ml: 0 })),
  setWater: vi.fn(() => Promise.resolve()),
  // The tab bar's other tabs, for hovering (NavBar.jsx)
  getRoutines: vi.fn(),
  getWorkouts: vi.fn(),
  getUsers: vi.fn(),
  getClients: vi.fn(),
  getMyCoach: vi.fn(),
}));
// Today: toast at breakfast. Yesterday: oats at breakfast and soup at lunch
getFood.mockImplementation((_t, day) =>
  Promise.resolve(
    day === today
      ? [food(1, 'breakfast', 'Toast')]
      : [food(2, 'breakfast', 'Oats'), food(3, 'lunch', 'Soup')],
  ),
);
// jsdom can't draw, so the picture is faked; saving goes through saveFile (share sheet in the apps)
vi.mock('html-to-image', () => ({ toBlob: vi.fn() }));
vi.mock('./saveFile', () => ({ default: vi.fn(() => Promise.resolve()) }));
const meal = (name) => within(screen.getByRole('region', { name }));
// A food's Edit and Remove, and a meal's Save as meal, are in its ⋯ menu
const fromMenu = (name, action) => {
  fireEvent.click(screen.getByRole('button', { name: `More for ${name}` }));
  return screen.getByRole('button', { name: action });
};

test('Copy previous day is offered only on an empty meal that had food the day before', async () => {
  render(<CaloriesScreen token="t" />);
  await screen.findByText('Toast');
  // Breakfast has food today, so its ⋯ offers Save as meal instead
  expect(meal('Breakfast').queryByRole('button', { name: 'Copy previous day' })).toBeNull();
  expect(meal('Breakfast').getByRole('button', { name: 'More for Breakfast' })).toBeTruthy();
  expect(meal('Lunch').getByRole('button', { name: 'Copy previous day' })).toBeTruthy();
  // Nothing at dinner yesterday, so nothing to copy, and nothing to save
  expect(meal('Dinner').queryByRole('button', { name: /Copy|Save|More/ })).toBeNull();
  fireEvent.click(meal('Lunch').getByRole('button', { name: 'Copy previous day' }));
  await waitFor(() => expect(addFoods).toHaveBeenCalled());
  expect(addFoods.mock.calls[0][1]).toMatchObject({
    date: today,
    meal: 'lunch',
    foods: [{ name: 'Soup' }],
  });
});

test("Save as meal is in the meal's ⋯, and keeps the meal's foods", async () => {
  render(<CaloriesScreen token="t" />);
  await screen.findByText('Toast');
  fireEvent.click(fromMenu('Breakfast', 'Save as meal'));
  await waitFor(() => expect(saveMeal).toHaveBeenCalled());
  expect(saveMeal.mock.calls[0][1].foods).toMatchObject([{ name: 'Toast' }]);
  expect(await screen.findByText('Saved to My foods. Log it again from + Add food.')).toBeTruthy();
});

test('a meal shows its totals under its name', async () => {
  render(<CaloriesScreen token="t" />);
  await screen.findByText('Toast');
  expect(meal('Breakfast').getByRole('heading').parentElement.textContent).toContain(
    '200\u00a0kcal',
  );
});

test('a food row shows its macros to one decimal place', async () => {
  render(<CaloriesScreen token="t" />);
  const row = (await screen.findByText('Toast')).closest('li');
  expect(row.textContent).toContain('P 2.5g');
});

test('removing a food loads the day again, but not the calorie target', async () => {
  render(<CaloriesScreen token="t" />);
  await screen.findByText('Toast');
  const days = getFood.mock.calls.length;
  fireEvent.click(fromMenu('Toast', 'Remove'));
  await waitFor(() => expect(getFood.mock.calls.length).toBe(days + 2));
  expect(deleteFood).toHaveBeenCalledWith('t', 1);
  expect(getHealth).toHaveBeenCalledTimes(1);
});

test('deleting the health data loads the day again, so the deleted foods go', async () => {
  render(<CaloriesScreen token="t" />);
  await screen.findByText('Toast');
  fireEvent.click(screen.getByRole('button', { name: 'Edit target' }));
  const days = getFood.mock.calls.length;
  fireEvent.click(screen.getByRole('button', { name: 'Delete my health data' }));
  fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
  await waitFor(() => expect(deleteHealth).toHaveBeenCalledWith('t'));
  await waitFor(() => expect(getFood.mock.calls.length).toBeGreaterThan(days));
});

test('a removed food goes at once, before the server answers', async () => {
  deleteFood.mockReturnValueOnce(new Promise(() => {}));
  render(<CaloriesScreen token="t" />);
  await screen.findByText('Toast');
  fireEvent.click(fromMenu('Toast', 'Remove'));
  expect(screen.queryByText('Toast')).toBeNull();
});

test('a remove that fails puts the food back, says why, and lets it be removed again', async () => {
  deleteFood.mockRejectedValueOnce(new Error("Couldn't connect."));
  render(<CaloriesScreen token="t" />);
  await screen.findByText('Toast');
  fireEvent.click(fromMenu('Toast', 'Remove'));
  expect(await screen.findByRole('alert')).toHaveProperty('textContent', "Couldn't connect.");
  expect(fromMenu('Toast', 'Remove').disabled).toBe(false);
});

test('opened after a mouse rests on its tab, the day shows at once', async () => {
  render(<NavBar token="t" page="home" showCalories onNavigate={() => {}} />);
  fireEvent.pointerEnter(screen.getByRole('button', { name: 'Calories' }), {
    pointerType: 'mouse',
  });
  await waitFor(() => expect(getFood).toHaveBeenCalledTimes(2)); // the day, and the day before
  cleanup();
  // Nothing answers now (the day, and the day before): only the copy can show
  const never = new Promise(() => {});
  getHealth.mockReturnValueOnce(never);
  getFood.mockReturnValueOnce(never).mockReturnValueOnce(never);
  render(<CaloriesScreen token="t" />);
  expect(screen.getByText('Toast')).toBeTruthy();
});

test("the day before is only for that button: if it can't load, the day still shows", async () => {
  getFood.mockImplementation((_t, day) =>
    day === today
      ? Promise.resolve([food(1, 'breakfast', 'Toast')])
      : Promise.reject(new Error('x')),
  );
  render(<CaloriesScreen token="t" />);
  await screen.findByText('Toast');
  expect(screen.queryByRole('button', { name: 'Copy previous day' })).toBeNull();
  expect(screen.queryByRole('alert')).toBeNull();
});

test('Export image saves the day as a PNG, then takes the hidden card away again', async () => {
  const png = new Blob(['png'], { type: 'image/png' });
  toBlob.mockResolvedValue(png);
  HTMLImageElement.prototype.decode = () => Promise.resolve();
  render(<CaloriesScreen token="t" />);
  await screen.findByText('Toast');
  // In the day's ⋯ menu, named after the day shown
  const day = new Date().toLocaleDateString(undefined, {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  });
  fireEvent.click(fromMenu(day, 'Export image'));
  await waitFor(() =>
    expect(saveFile).toHaveBeenCalledWith(`calories-${today}.png`, 'image/png', png),
  );
  // The picture: each meal with food, its total, then its foods
  const card = toBlob.mock.calls[0][0];
  expect(card.textContent).toContain('Breakfast200 kcalToast200 kcal');
  expect(card.textContent).not.toContain('Lunch');
  // The macros as the home screen shows them, each in its colour
  expect(card.querySelector('.macro-tiles')).not.toBeNull();
  // The page holds each food once again
  await waitFor(() => expect(screen.getAllByText('Toast')).toHaveLength(1));
});

test('Recipes opens from the Calories page, after the meals', async () => {
  const onOpenRecipes = vi.fn();
  render(<CaloriesScreen token="t" plus={false} onOpenRecipes={onOpenRecipes} />);
  await screen.findByText('Toast');
  const recipes = screen.getByRole('button', { name: /^Recipes/ });
  expect(recipes.textContent).toContain('Part of BarMetric Plus');
  fireEvent.click(recipes);
  expect(onOpenRecipes).toHaveBeenCalled();
});

test('before a calorie target is set, Recipes is still there under the form', async () => {
  getHealth.mockResolvedValueOnce(null);
  const onOpenRecipes = vi.fn();
  render(<CaloriesScreen token="t" plus onOpenRecipes={onOpenRecipes} />);
  expect(await screen.findByLabelText('Height (cm)'), 'the target form shows').toBeTruthy();
  const recipes = screen.getByRole('button', { name: /^Recipes/ });
  expect(recipes.textContent).toContain('Your own and high-protein ones');
  fireEvent.click(recipes);
  expect(onOpenRecipes).toHaveBeenCalled();
});

test("switched off in Account, Recipes isn't on the Calories page", async () => {
  localStorage.setItem('show-recipes', '0');
  render(<CaloriesScreen token="t" plus onOpenRecipes={vi.fn()} />);
  await screen.findByText('Toast');
  expect(screen.queryByRole('button', { name: /^Recipes/ })).toBeNull();
});

test('before a target is set, a food the server refused still shows, and can be discarded', async () => {
  getHealth.mockResolvedValueOnce(null);
  const token = `x.${btoa(JSON.stringify({ sub: '7' }))}.y`;
  const refused = { clientId: 'c1', date: today, meal: 'lunch', name: 'Oats', kcal: 300 };
  localStorage.setItem(
    'outbox',
    JSON.stringify([{ userId: '7', food: refused, error: 'That day is full.' }]),
  );
  render(<CaloriesScreen token={token} />);
  expect(await screen.findByLabelText('Height (cm)'), 'the target form shows').toBeTruthy();
  expect(screen.getByText(/couldn't be saved: That day is full\./)).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Discard it' }));
  expect(JSON.parse(localStorage.getItem('outbox'))).toEqual([]);
  expect(screen.queryByRole('button', { name: 'Discard it' })).toBeNull();
});
