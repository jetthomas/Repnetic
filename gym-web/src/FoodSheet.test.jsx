import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { expect, test, vi } from 'vitest';
import { addFood } from './api';
import FoodSheet from './FoodSheet';

vi.mock('./api', () => ({
  getRecentFood: vi.fn(() => Promise.resolve([])),
  getSavedMeals: vi.fn(() => Promise.resolve([])),
  addFood: vi.fn(() => Promise.resolve()),
}));

const type = (label, value) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
const value = (label) => screen.getByLabelText(label).value;

test('macros take decimals, with a comma too, and fill in whole calories', async () => {
  const onAdded = vi.fn();
  render(
    <FoodSheet token="t" date="2026-11-30" meal="lunch" onAdded={onAdded} onClose={vi.fn()} />,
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
  expect(addFood).toHaveBeenCalledWith('t', {
    date: '2026-11-30',
    meal: 'lunch',
    name: 'Yoghurt',
    kcal: 56,
    proteinG: 2.5,
    carbsG: 10.25,
    fatG: 0.5,
  });
});

test('calories typed by hand stay put, and take whole numbers only', () => {
  render(
    <FoodSheet token="t" date="2026-11-30" meal="lunch" onAdded={vi.fn()} onClose={vi.fn()} />,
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
  render(<FoodSheet token="t" date="2026-11-30" food={food} onAdded={vi.fn()} onClose={vi.fn()} />);
  expect([value('Protein (g)'), value('Carbs (g)'), value('Fat (g)')]).toEqual([
    '5.5',
    '27',
    '2.75',
  ]);
});

test('typing a popular food suggests it, and a tap fills in its usual portion', async () => {
  const onAdded = vi.fn();
  render(
    <FoodSheet token="t" date="2026-11-30" meal="lunch" onAdded={onAdded} onClose={vi.fn()} />,
  );
  type('Food', 'ban');
  fireEvent.click(screen.getByRole('button', { name: /^Banana ?118 g · 105 kcal$/ }));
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
  expect(addFood).toHaveBeenCalledWith('t', {
    date: '2026-11-30',
    meal: 'lunch',
    name: 'Banana (236 g)',
    kcal: 210,
    proteinG: 3,
    carbsG: 54,
    fatG: 1,
  });
});

test('a food typed by hand is left alone: nothing fills in without a tap', () => {
  render(
    <FoodSheet token="t" date="2026-11-30" meal="lunch" onAdded={vi.fn()} onClose={vi.fn()} />,
  );
  type('Food', 'Apple');
  expect(value('Calories')).toBe('');
  type('Food', 'Apple pie');
  expect(value('Calories')).toBe('');
  expect(screen.queryByRole('button', { name: /^Apple/ })).toBeNull();
});

test('a pick from the keyboard moves focus on to its grams; a tap leaves the phone keyboard down', () => {
  render(
    <FoodSheet token="t" date="2026-11-30" meal="lunch" onAdded={vi.fn()} onClose={vi.fn()} />,
  );
  const grams = () => screen.getByLabelText('Grams eaten');
  type('Food', 'egg');
  fireEvent.click(screen.getByRole('button', { name: /^Egg ?50 g/ }), { detail: 1 });
  expect(document.activeElement).not.toBe(grams());
  type('Food', 'egg');
  // A click from the keyboard (Enter or Space) has no pointer presses: detail 0
  fireEvent.click(screen.getByRole('button', { name: /^Egg ?50 g/ }), { detail: 0 });
  expect(document.activeElement).toBe(grams());
});

test('Add stops on too many calories, and on a blank name, and says why', () => {
  addFood.mockClear();
  render(
    <FoodSheet token="t" date="2026-11-30" meal="lunch" onAdded={vi.fn()} onClose={vi.fn()} />,
  );
  type('Calories', '20000');
  fireEvent.click(screen.getByRole('button', { name: 'Add' }));
  expect(screen.getByText('Calories must be 0 to 10,000.')).toBeTruthy();
  expect(screen.getByText('Enter a name for the food.')).toBeTruthy();
  expect(addFood).not.toHaveBeenCalled();
});
