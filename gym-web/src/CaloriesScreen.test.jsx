import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { toBlob } from 'html-to-image';
import { beforeEach, expect, test, vi } from 'vitest';
import { addFoods, deleteFood, deleteHealth, getFood, getHealth, saveMeal } from './api';
import CaloriesScreen, { Meter } from './CaloriesScreen';
import NavBar from './NavBar';
import saveFile from './saveFile';
import { forgetLoads } from './useLoad';
import { dayKey } from './week';

const token = `x.${btoa(JSON.stringify({ sub: '7' }))}.y`;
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
// Today: toast at breakfast. Yesterday: oats at breakfast and soup at lunch. Set again for each test, as
// one of them makes yesterday fail
beforeEach(() => {
  getFood.mockImplementation((_t, day) =>
    Promise.resolve(
      day === today
        ? [food(1, 'breakfast', 'Toast')]
        : [food(2, 'breakfast', 'Oats'), food(3, 'lunch', 'Soup')],
    ),
  );
});
// jsdom can't draw, so the picture is faked; saving goes through saveFile (share sheet in the apps)
vi.mock('html-to-image', () => ({ toBlob: vi.fn() }));
vi.mock('./saveFile', () => ({ default: vi.fn(() => Promise.resolve()) }));
const meal = (name) => within(screen.getByRole('region', { name }));
// A food's Edit and Remove, and a meal's Save as meal, open from its own name; the day's from its ⋯
const openMenu = (name) =>
  fireEvent.click(screen.getByRole('button', { name: new RegExp(`^(More for )?${name}`) }));
const fromMenu = (name, action) => {
  openMenu(name);
  return screen.getByRole('button', { name: action });
};

test('Copy previous day is offered only on an empty meal that had food the day before', async () => {
  render(<CaloriesScreen token={token} />);
  await screen.findByText('Toast');
  // Breakfast has food today, so its name opens a menu instead
  expect(meal('Breakfast').queryByRole('button', { name: 'Copy previous day' })).toBeNull();
  expect(meal('Breakfast').getByRole('button', { name: 'Breakfast' })).toBeTruthy();
  expect(meal('Lunch').getByRole('button', { name: 'Copy previous day' })).toBeTruthy();
  // Nothing at dinner yesterday, so nothing to copy, and nothing to save
  expect(meal('Dinner').queryByRole('button', { name: /Copy|^Dinner/ })).toBeNull();
  fireEvent.click(meal('Lunch').getByRole('button', { name: 'Copy previous day' }));
  await waitFor(() => expect(addFoods).toHaveBeenCalled());
  expect(addFoods.mock.calls[0][1]).toMatchObject({
    date: today,
    meal: 'lunch',
    foods: [{ name: 'Soup' }],
  });
});

test("Save as meal is in the meal's menu, and keeps the meal's foods", async () => {
  render(<CaloriesScreen token={token} />);
  await screen.findByText('Toast');
  fireEvent.click(fromMenu('Breakfast', 'Save as meal'));
  await waitFor(() => expect(saveMeal).toHaveBeenCalled());
  expect(saveMeal.mock.calls[0][1].foods).toMatchObject([{ name: 'Toast' }]);
  expect(
    await screen.findByText('Saved to My foods. Tap + on a meal to log it again.'),
  ).toBeTruthy();
});

test("a meal shows its calories, and its menu and a food's show the macros to one decimal place", async () => {
  getFood.mockResolvedValueOnce([food(1, 'breakfast', 'Toast'), food(4, 'breakfast', 'Jam')]);
  render(<CaloriesScreen token={token} />);
  // Its macros too, which only a computer shows (index.css)
  expect(
    (await screen.findByText('Toast')).closest('button').textContent.replace(/\u00a0/g, ' '),
  ).toBe('Toast200 kcalP 2.5gC 30gF 5g200 kcal');
  expect(meal('Breakfast').getByText('400 kcal')).toBeTruthy();
  const facts = () => screen.getByRole('dialog').querySelector('dl').textContent;
  openMenu('Breakfast');
  expect(facts()).toBe('kcal400Protein5 gCarbs60 gFat10 g');
  fireEvent.click(screen.getByRole('button', { name: 'Done' }));
  openMenu('Toast');
  expect(facts()).toBe('kcal200Protein2.5 gCarbs30 gFat5 g');
});

test('while the day loads its meals are there, with no made-up 0 kcal', async () => {
  let arrive;
  getFood.mockReturnValueOnce(new Promise((r) => (arrive = r)));
  render(<CaloriesScreen token={token} />);
  await screen.findByRole('region', { name: 'Dinner' });
  expect(screen.queryByText('0 kcal')).toBeNull();
  expect(meal('Dinner').getByRole('button', { name: 'Add food to Dinner' })).toBeTruthy();
  await act(async () => arrive([]));
  expect(meal('Dinner').getByText('0 kcal')).toBeTruthy();
});

test('removing a food loads the day again, but not the calorie target', async () => {
  render(<CaloriesScreen token={token} />);
  await screen.findByText('Toast');
  const days = getFood.mock.calls.length;
  fireEvent.click(fromMenu('Toast', 'Remove'));
  await waitFor(() => expect(getFood.mock.calls.length).toBe(days + 2));
  expect(deleteFood).toHaveBeenCalledWith(token, 1);
  expect(getHealth).toHaveBeenCalledTimes(1);
});

test('deleting the health data loads the day again, so the deleted foods go', async () => {
  render(<CaloriesScreen token={token} />);
  await screen.findByText('Toast');
  const day = new Date().toLocaleDateString(undefined, { weekday: 'short' });
  fireEvent.click(fromMenu(day, /^Edit target/));
  const days = getFood.mock.calls.length;
  fireEvent.click(screen.getByRole('button', { name: 'Delete my health data' }));
  fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
  await waitFor(() => expect(deleteHealth).toHaveBeenCalledWith(token));
  await waitFor(() => expect(getFood.mock.calls.length).toBeGreaterThan(days));
});

test('a removed food goes at once, before the server answers', async () => {
  deleteFood.mockReturnValueOnce(new Promise(() => {}));
  render(<CaloriesScreen token={token} />);
  await screen.findByText('Toast');
  fireEvent.click(fromMenu('Toast', 'Remove'));
  expect(screen.queryByText('Toast')).toBeNull();
});

test('a remove that fails puts the food back, says why, and lets it be removed again', async () => {
  deleteFood.mockRejectedValueOnce(new Error("Couldn't connect."));
  render(<CaloriesScreen token={token} />);
  await screen.findByText('Toast');
  fireEvent.click(fromMenu('Toast', 'Remove'));
  expect(await screen.findByRole('alert')).toHaveProperty('textContent', "Couldn't connect.");
  expect(fromMenu('Toast', 'Remove').disabled).toBe(false);
});

test('opened after a mouse rests on its tab, the day shows at once', async () => {
  render(<NavBar token={token} page="home" showCalories onNavigate={() => {}} />);
  fireEvent.pointerEnter(screen.getByRole('button', { name: 'Calories' }), {
    pointerType: 'mouse',
  });
  await waitFor(() => expect(getFood).toHaveBeenCalledTimes(2)); // the day, and the day before
  cleanup();
  // Nothing answers now (the day, and the day before): only the copy can show
  const never = new Promise(() => {});
  getHealth.mockReturnValueOnce(never);
  getFood.mockReturnValueOnce(never).mockReturnValueOnce(never);
  render(<CaloriesScreen token={token} />);
  expect(screen.getByText('Toast')).toBeTruthy();
});

test("the day before is only for that button: if it can't load, the day still shows", async () => {
  getFood.mockImplementation((_t, day) =>
    day === today
      ? Promise.resolve([food(1, 'breakfast', 'Toast')])
      : Promise.reject(new Error('x')),
  );
  render(<CaloriesScreen token={token} />);
  await screen.findByText('Toast');
  expect(screen.queryByRole('button', { name: 'Copy previous day' })).toBeNull();
  expect(screen.queryByRole('alert')).toBeNull();
});

test('Export image saves the day as a PNG, then takes the hidden card away again', async () => {
  const png = new Blob(['png'], { type: 'image/png' });
  toBlob.mockResolvedValue(png);
  HTMLImageElement.prototype.decode = () => Promise.resolve();
  render(<CaloriesScreen token={token} />);
  await screen.findByText('Toast');
  // In the day's ⋯ menu, named after the day shown
  const day = new Date().toLocaleDateString(undefined, {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  });
  fireEvent.click(fromMenu(day, 'Export image'));
  await waitFor(() =>
    expect(saveFile).toHaveBeenCalledWith(`calories-${today}.png`, 'image/png', png, undefined),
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

test('Recipes, switched on, opens from the Calories page, after the meals', async () => {
  localStorage.setItem('show-recipes', '1');
  const onOpenRecipes = vi.fn();
  render(<CaloriesScreen token={token} plus={false} onOpenRecipes={onOpenRecipes} />);
  await screen.findByText('Toast');
  const recipes = screen.getByRole('button', { name: /^Recipes/ });
  expect(recipes.textContent).toContain('Part of Repnetic Plus');
  fireEvent.click(recipes);
  expect(onOpenRecipes).toHaveBeenCalled();
});

test('before a calorie target is set, Recipes is still there under the set-up', async () => {
  localStorage.setItem('show-recipes', '1');
  getHealth.mockResolvedValueOnce(null);
  const onOpenRecipes = vi.fn();
  render(<CaloriesScreen token={token} plus onOpenRecipes={onOpenRecipes} />);
  expect(await screen.findByText('What’s your goal?'), 'the set-up shows').toBeTruthy();
  const recipes = screen.getByRole('button', { name: /^Recipes/ });
  expect(recipes.textContent).toContain('Your own and high-protein ones');
  fireEvent.click(recipes);
  expect(onOpenRecipes).toHaveBeenCalled();
});

test("Recipes isn't on the Calories page until it's switched on in Account", async () => {
  localStorage.removeItem('show-recipes');
  render(<CaloriesScreen token={token} plus onOpenRecipes={vi.fn()} />);
  await screen.findByText('Toast');
  expect(screen.queryByRole('button', { name: /^Recipes/ })).toBeNull();
});

test('before a target is set, a food the server refused still shows, and can be discarded', async () => {
  getHealth.mockResolvedValueOnce(null);
  const refused = { clientId: 'c1', date: today, meal: 'lunch', name: 'Oats', kcal: 300 };
  localStorage.setItem(
    'outbox',
    JSON.stringify([{ userId: '7', food: refused, error: 'That day is full.' }]),
  );
  render(<CaloriesScreen token={token} />);
  expect(await screen.findByText('What’s your goal?'), 'the set-up shows').toBeTruthy();
  expect(screen.getByText(/couldn't be saved: That day is full\./)).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Discard it' }));
  expect(JSON.parse(localStorage.getItem('outbox'))).toEqual([]);
  expect(screen.queryByRole('button', { name: 'Discard it' })).toBeNull();
});

test('left open overnight, the page moves on to the new day; a past day picked stays', async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  try {
    vi.setSystemTime(new Date(2026, 11, 22, 22, 0));
    render(<CaloriesScreen token={token} />);
    await screen.findByText('Tue, Dec 22');
    vi.setSystemTime(new Date(2026, 11, 23, 7, 0));
    fireEvent(document, new Event('visibilitychange', { bubbles: true }));
    expect(screen.getByText('Wed, Dec 23')).toBeTruthy();
    expect(screen.getByRole('heading', { level: 1, name: 'Today' })).toBeTruthy();
    await waitFor(() => expect(getFood).toHaveBeenCalledWith(token, '2026-12-23'));

    fireEvent.change(screen.getByLabelText('Pick a day'), { target: { value: '2026-12-01' } });
    expect(screen.getByText('Tue, Dec 1')).toBeTruthy();
    vi.setSystemTime(new Date(2026, 11, 24, 7, 0));
    fireEvent(document, new Event('visibilitychange', { bubbles: true }));
    expect(screen.getByText('Tue, Dec 1')).toBeTruthy();
    // A typed future day is today
    fireEvent.change(screen.getByLabelText('Pick a day'), { target: { value: '2027-01-01' } });
    expect(screen.getByText('Thu, Dec 24')).toBeTruthy();
  } finally {
    vi.useRealTimers();
  }
});

test('a target raised to the minimum says so', async () => {
  getHealth.mockResolvedValueOnce({
    goal: 'lose',
    sex: 'female',
    birthDate: '1990-01-01',
    heightCm: 150,
    weightKg: 45,
    activity: 1,
  });
  render(<CaloriesScreen token={token} />);
  expect(await screen.findByText('Your target was raised')).toBeTruthy();
  expect(screen.getByText(/We don't go below 1,200 a day/)).toBeTruthy();
});

test('a goal of 0 g with none eaten is an empty bar, and any eaten fills it', () => {
  const full = (value) => {
    const { container } = render(<Meter value={value} max={0} />);
    return container.querySelector('span').style.getPropertyValue('--v');
  };
  expect(full(0)).toBe('0');
  expect(full(5)).toBe('1');
});

test('while the target loads the day is there, its numbers hidden; for a member with none, the first step', async () => {
  localStorage.removeItem('page-shape');
  forgetLoads();
  const { container, unmount } = render(<CaloriesScreen token={token} />);
  expect(container.querySelector('.no-target').getAttribute('aria-hidden')).toBe('true');
  expect(screen.getByRole('region', { name: 'Breakfast' })).toBeTruthy();
  await screen.findByText('Toast');
  expect(container.querySelector('.no-target')).toBeNull();
  unmount();

  getHealth.mockResolvedValueOnce(null);
  forgetLoads();
  const first = render(<CaloriesScreen token={token} />);
  await screen.findByText('What’s your goal?');
  first.unmount();

  // The next visit: no target last time
  getHealth.mockResolvedValueOnce(null);
  forgetLoads();
  const { container: again } = render(<CaloriesScreen token={token} />);
  expect(screen.getByText('What’s your goal?')).toBeTruthy();
  expect(again.querySelector('[inert]'), 'not to be answered yet').toBeTruthy();
  expect(screen.queryByRole('region', { name: 'Breakfast' })).toBeNull();
  await waitFor(() => expect(again.querySelector('[inert]')).toBeNull());
});
