import { render, screen } from '@testing-library/react';
import { expect, test, vi } from 'vitest';
import CaloriesCard from './CaloriesCard';

// Own macros make the goal exact: 4 × 150 + 4 × 300 + 9 × 80 = 2,520 kcal
const profile = { proteinTargetG: 150, carbsTargetG: 300, fatTargetG: 80 };
const entry = (id, meal, kcal, name = 'Oats') => ({
  id,
  meal,
  name,
  kcal,
  proteinG: 0,
  carbsG: 0,
  fatG: 0,
});
const text = (selector) => document.querySelector(selector).textContent;

test("the dashboard's calories are what's left, a ring per macro, and eaten out of the goal", () => {
  const lunch = { ...entry(1, 'lunch', 1020), proteinG: 75, carbsG: 0, fatG: 100 };
  render(<CaloriesCard profile={profile} entries={[lunch]} onOpen={vi.fn()} />);
  expect(screen.getByRole('heading', { name: 'Calories' })).toBeTruthy();
  expect(text('.kcal-left')).toBe('1,500 kcal left');
  expect(text('.kcal-eaten')).toBe('1,020 of 2,520 kcal eaten');
  expect(text('.macro-legend div')).toBe('Protein75 of 150 g');
  const fills = [...document.querySelectorAll('.macro-ring-fill')];
  expect(
    fills.map((c) => c.getAttribute('stroke-dasharray')),
    'no carbs: no dot; fat past its goal stops full',
  ).toEqual(['50 100', '100 100']);
});

test('past the goal it says how far over', () => {
  render(<CaloriesCard profile={profile} entries={[entry(1, 'dinner', 2700)]} onOpen={vi.fn()} />);
  expect(text('.kcal-left')).toBe('180 kcal over');
});
