import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { expect, test, vi } from 'vitest';
import { addFoods, updateFood } from './api';
import SwapsCard from './SwapsCard';

vi.mock('./api', () => ({
  addFoods: vi.fn(() => Promise.resolve()),
  updateFood: vi.fn(() => Promise.resolve()),
}));

const cheddar = {
  id: 9,
  meal: 'lunch',
  name: 'Cheddar (30 g)',
  kcal: 121,
  proteinG: 7,
  carbsG: 1,
  fatG: 10,
};
const toast = {
  id: 3,
  meal: 'breakfast',
  name: 'Toast',
  kcal: 80,
  proteinG: 3,
  carbsG: 15,
  fatG: 1,
};

test('a day with nothing low in protein and high in fat shows no swaps', () => {
  const { container } = render(
    <SwapsCard token="t" date="2026-11-30" entries={[toast]} onChanged={vi.fn()} />,
  );
  expect(container.textContent).toBe('');
});

test('Swap replaces the food in its meal; a meal idea is logged to its own meal', async () => {
  const onChanged = vi.fn();
  render(
    <SwapsCard token="t" date="2026-11-30" entries={[toast, cheddar]} onChanged={onChanged} />,
  );
  expect(screen.getByText('Better swaps')).toBeTruthy();
  fireEvent.click(
    screen.getByRole('button', { name: 'Swap Cheddar (30 g) for Cottage cheese (100 g)' }),
  );
  await waitFor(() => expect(onChanged).toHaveBeenCalledTimes(1));
  expect(updateFood).toHaveBeenCalledWith('t', 9, {
    date: '2026-11-30',
    meal: 'lunch',
    name: 'Cottage cheese (100 g)',
    kcal: 81,
    proteinG: 11,
    carbsG: 5,
    fatG: 2,
  });
  fireEvent.click(screen.getByRole('button', { name: 'Add to breakfast' }));
  await waitFor(() => expect(onChanged).toHaveBeenCalledTimes(2));
  expect(addFoods.mock.calls[0][1]).toMatchObject({ date: '2026-11-30', meal: 'breakfast' });
  expect(addFoods.mock.calls[0][1].foods.map((f) => f.name)).toEqual([
    'Greek yogurt, fat-free (200 g)',
    'Oats (30 g)',
    'Blueberries (80 g)',
  ]);
});
