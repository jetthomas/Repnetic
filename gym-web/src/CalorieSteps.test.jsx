import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, expect, test, vi } from 'vitest';
import { saveHealth } from './api';
import CalorieSteps from './CalorieSteps';

vi.mock('./api', () => ({ saveHealth: vi.fn(() => Promise.resolve()) }));

const type = (label, value) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
const tap = (name) => fireEvent.click(screen.getByRole('button', { name }));
const next = () => screen.getByRole('button', { name: 'Next' });
const title = (text) => screen.findByRole('heading', { name: text });
// As every member has: only the date of birth given at sign-up
const known = { goal: null, birthDate: '1998-05-14', weightKg: null };

beforeEach(() => {
  saveHealth.mockClear();
  window.history.replaceState(null, '');
});

test('four steps make an estimate, saved with the weight as a weigh-in', async () => {
  const onSaved = vi.fn();
  render(<CalorieSteps token="t" profile={known} today="2026-12-23" onSaved={onSaved} />);
  expect(next().disabled, 'no goal yet').toBe(true);
  fireEvent.click(screen.getByLabelText(/^Lean bulk/));
  tap('Next');
  expect(document.activeElement).toBe(await title('About you'));
  expect(screen.getByText('From when you signed up.')).toBeTruthy();
  type('Weight (kg)', '74.2');
  expect(next().disabled, 'no height yet').toBe(true);
  type('Height (cm)', '178');
  type('Sex', 'male');
  tap('Next');
  fireEvent.click(screen.getByLabelText(/^Moderate/));
  tap('Next');
  // 10 × 74.2 + 6.25 × 178 − 5 × 28 + 5, × 1.55, + 250
  expect(screen.getByText(/2,?920/).textContent).toMatch(/kcal a day$/);
  tap('Save');
  await waitFor(() => expect(onSaved).toHaveBeenCalled());
  expect(saveHealth.mock.calls[0][1]).toEqual({
    goal: 'lean_bulk',
    birthDate: '1998-05-14',
    sex: 'male',
    heightCm: 178,
    weightKg: 74.2,
    activity: 3,
    kcalTarget: null,
    proteinTargetG: null,
    carbsTargetG: null,
    fatTargetG: null,
    today: '2026-12-23',
  });
});

test('their own number needs none of the answers about them', async () => {
  render(<CalorieSteps token="t" profile={known} today="2026-12-23" onSaved={vi.fn()} />);
  fireEvent.click(screen.getByLabelText(/^Maintain/));
  tap('Next');
  tap('Use my own number');
  await title('Your daily target');
  expect(screen.queryByRole('button', { name: 'Use the estimate' })).toBeNull();
  type('Daily calories', '500');
  expect(screen.getByRole('button', { name: 'Save' }).disabled, 'too few').toBe(true);
  type('Daily calories', '2200');
  tap('Save');
  await waitFor(() => expect(saveHealth).toHaveBeenCalled());
  expect(saveHealth.mock.calls[0][1]).toMatchObject({
    kcalTarget: 2200,
    weightKg: null,
    today: null,
  });
});

test("the phone's Back goes one step back, with the answers kept", async () => {
  render(<CalorieSteps token="t" profile={known} today="2026-12-23" onSaved={vi.fn()} />);
  fireEvent.click(screen.getByLabelText(/^Bulk/));
  tap('Next');
  await title('About you');
  window.history.back();
  await title('What’s your goal?');
  expect(screen.getByLabelText(/^Bulk/).checked).toBe(true);
});
