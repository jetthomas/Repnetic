import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { expect, test, vi } from 'vitest';
import { saveHealth } from './api';
import ProfileForm from './ProfileForm';

vi.mock('./api', () => ({
  saveHealth: vi.fn(() => Promise.resolve()),
  deleteHealth: vi.fn(() => Promise.resolve()),
}));

const type = (label, value) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
const status = () => screen.getByRole('status').textContent;
const save = () => screen.getByRole('button', { name: 'Save' });

test('own macros make the calorie target, over your own calories, and are saved', async () => {
  const onSaved = vi.fn();
  render(<ProfileForm token="t" profile={null} today="2026-11-30" onSaved={onSaved} />);
  type('Or set your own daily calories', '3000');
  type('Protein (g)', '180');
  type('Carbs (g)', '250');
  type('Fat (g)', '70');
  // 4 × 180 + 4 × 250 + 9 × 70
  expect(status()).toMatch(/2,?350 kcal a day/);
  expect(status()).toContain('From your own macros');
  fireEvent.click(save());
  await waitFor(() => expect(onSaved).toHaveBeenCalled());
  expect(saveHealth.mock.calls[0][1]).toMatchObject({
    kcalTarget: 3000,
    proteinTargetG: 180,
    carbsTargetG: 250,
    fatTargetG: 70,
  });
});

test("one or two macros can't be saved, and saved ones show when the form opens again", () => {
  const { unmount } = render(
    <ProfileForm token="t" profile={null} today="2026-11-30" onSaved={vi.fn()} />,
  );
  type('Or set your own daily calories', '2000');
  expect(save().disabled).toBe(false);
  type('Protein (g)', '150');
  expect(status()).toBe('Fill in protein, carbs and fat, or leave all three blank.');
  expect(save().disabled).toBe(true);
  unmount();
  const profile = { goal: 'bulk', proteinTargetG: 200, carbsTargetG: 300, fatTargetG: 80 };
  render(<ProfileForm token="t" profile={profile} today="2026-11-30" onSaved={vi.fn()} />);
  expect(screen.getByLabelText('Fat (g)').value).toBe('80');
  expect(status()).toMatch(/2,?720 kcal a day/);
});
