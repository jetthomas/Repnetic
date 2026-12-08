import { render, screen } from '@testing-library/react';
import { expect, test, vi } from 'vitest';
import CaloriesCard, { LastEntryCard } from './CaloriesCard';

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

test("the dashboard's calories are what's left over one bar, and eaten out of the goal", () => {
  render(<CaloriesCard profile={profile} entries={[entry(1, 'lunch', 1020)]} onOpen={vi.fn()} />);
  expect(screen.getByRole('heading', { name: 'Calories' })).toBeTruthy();
  expect(text('.kcal-bar p')).toBe('1,500 kcal left');
  expect(text('.kcal-bar .row-sub')).toBe('1,020 of 2,520 kcal eaten');
  expect(document.querySelector('.kcal-bar .meter span').style.getPropertyValue('--v')).toBe(
    String(1020 / 2520),
  );
  expect(document.querySelector('.ring'), 'the ring is only on the Calories page').toBeNull();
});

test('past the goal it says how far over, and the bar stops full', () => {
  render(<CaloriesCard profile={profile} entries={[entry(1, 'dinner', 2700)]} onOpen={vi.fn()} />);
  expect(text('.kcal-bar p')).toBe('180 kcal over');
  expect(document.querySelector('.kcal-bar .meter span').style.getPropertyValue('--v')).toBe('1');
});

test('the last entry says its calories and meal in words, with no dots or arrow', () => {
  render(
    <LastEntryCard
      profile={profile}
      entries={[entry(1, 'lunch', 500), entry(2, 'snacks', 340, 'Protein shake')]}
      onOpen={vi.fn()}
    />,
  );
  expect(screen.getByRole('heading', { name: 'Last entry' })).toBeTruthy();
  expect(text('.last-entry p')).toBe('Protein shake');
  expect(text('.last-entry .row-sub')).toBe('340 kcal in Snacks');
  expect(screen.getByRole('button', { name: 'View daily log' }).textContent).toBe('View daily log');
});
