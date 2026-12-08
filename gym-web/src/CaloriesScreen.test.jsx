import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { toBlob } from 'html-to-image';
import { expect, test, vi } from 'vitest';
import { addFoods, deleteFood, getFood, getHealth } from './api';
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
  getFood: vi.fn(),
  deleteFood: vi.fn(() => Promise.resolve()),
  addFoods: vi.fn(() => Promise.resolve()),
  getWeights: vi.fn(() => Promise.resolve([])),
  logWeight: vi.fn(() => Promise.resolve()),
  getWater: vi.fn((_t, date) => Promise.resolve({ date, ml: 0 })),
  setWater: vi.fn(() => Promise.resolve()),
  getMeasurements: vi.fn(() => Promise.resolve([])),
  // The tab bar's other tabs, for hovering (NavBar.jsx)
  getRoutines: vi.fn(),
  getWorkouts: vi.fn(),
  getUsers: vi.fn(),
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

test('Copy previous day is offered only on an empty meal that had food the day before', async () => {
  render(<CaloriesScreen token="t" />);
  await screen.findByText('Toast');
  // Breakfast has food today, so it offers Save as meal instead
  expect(meal('Breakfast').queryByRole('button', { name: 'Copy previous day' })).toBeNull();
  expect(meal('Breakfast').getByRole('button', { name: 'Save as meal' })).toBeTruthy();
  expect(meal('Lunch').getByRole('button', { name: 'Copy previous day' })).toBeTruthy();
  // Nothing at dinner yesterday, so nothing to copy
  expect(meal('Dinner').queryByRole('button', { name: /Copy|Save/ })).toBeNull();
  fireEvent.click(meal('Lunch').getByRole('button', { name: 'Copy previous day' }));
  await waitFor(() => expect(addFoods).toHaveBeenCalled());
  expect(addFoods.mock.calls[0][1]).toMatchObject({
    date: today,
    meal: 'lunch',
    foods: [{ name: 'Soup' }],
  });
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
  fireEvent.click(screen.getByRole('button', { name: 'Remove Toast' }));
  await waitFor(() => expect(getFood.mock.calls.length).toBe(days + 2));
  expect(deleteFood).toHaveBeenCalledWith('t', 1);
  expect(getHealth).toHaveBeenCalledTimes(1);
});

test('a removed food goes at once, before the server answers', async () => {
  deleteFood.mockReturnValueOnce(new Promise(() => {}));
  render(<CaloriesScreen token="t" />);
  await screen.findByText('Toast');
  fireEvent.click(screen.getByRole('button', { name: 'Remove Toast' }));
  expect(screen.queryByText('Toast')).toBeNull();
});

test('a remove that fails puts the food back, says why, and lets it be removed again', async () => {
  deleteFood.mockRejectedValueOnce(new Error("Couldn't connect."));
  render(<CaloriesScreen token="t" />);
  await screen.findByText('Toast');
  fireEvent.click(screen.getByRole('button', { name: 'Remove Toast' }));
  expect(await screen.findByRole('alert')).toHaveProperty('textContent', "Couldn't connect.");
  expect(screen.getByRole('button', { name: 'Remove Toast' }).disabled).toBe(false);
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

test('logging a weight loads the calorie target again, which is worked out from it', async () => {
  render(<CaloriesScreen token="t" />);
  await screen.findByText('Toast');
  fireEvent.change(screen.getByLabelText(/Today's weight/), { target: { value: '80' } });
  fireEvent.click(screen.getByRole('button', { name: 'Log' }));
  await waitFor(() => expect(getHealth).toHaveBeenCalledTimes(2));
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
  fireEvent.click(screen.getByRole('button', { name: 'Export image' }));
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
