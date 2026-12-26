import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { expect, test, vi } from 'vitest';
import { getHealth, saveHealth } from './api';
import ProfileForm from './ProfileForm';

vi.mock('./api', () => ({
  getHealth: vi.fn(),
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

test('too small shows once typing pauses, too big at once, and either clears as soon as it is fixed', () => {
  vi.useFakeTimers();
  render(<ProfileForm token="t" profile={null} today="2026-11-30" onSaved={vi.fn()} />);
  const height = screen.getByLabelText('Height (cm)');
  const error = () => screen.queryByText('Height must be 50 to 272 cm.');
  type('Height (cm)', '18');
  // Not mid-number: 180 is "18" on the way
  expect(error()).toBeNull();
  expect(height.getAttribute('aria-invalid')).toBe('false');
  act(() => vi.advanceTimersByTime(1000));
  expect(error()).toBeTruthy();
  expect(height.getAttribute('aria-invalid')).toBe('true');
  expect(height.getAttribute('aria-describedby')).toBe('height-error');
  type('Height (cm)', '180');
  expect(error()).toBeNull();
  expect(height.getAttribute('aria-invalid')).toBe('false');
  // More digits can't bring 1800 back down, so there's no wait
  type('Height (cm)', '1800');
  expect(error()).toBeTruthy();
  vi.useRealTimers();
});

test('Save stops on a wrong box that was never left, and shows its error', () => {
  saveHealth.mockClear();
  render(<ProfileForm token="t" profile={null} today="2026-11-30" onSaved={vi.fn()} />);
  type('Or set your own daily calories', '2000');
  type('Weight (kg)', '5');
  fireEvent.click(save());
  expect(screen.getByText('Weight must be 20 to 500 kg.')).toBeTruthy();
  expect(saveHealth).not.toHaveBeenCalled();
});

test('macros that come to too few calories say so, and Save waits', () => {
  render(<ProfileForm token="t" profile={null} today="2026-11-30" onSaved={vi.fn()} />);
  type('Protein (g)', '10');
  type('Carbs (g)', '10');
  type('Fat (g)', '10');
  expect(status()).toBe('Your macros must come to 800 to 10,000 calories.');
  expect(save().disabled).toBe(true);
});

test('the saved date of birth fills three boxes; a half-typed one stops Save, a blank one saves as none', async () => {
  const onSaved = vi.fn();
  const profile = { goal: 'bulk', kcalTarget: 2500, birthDate: '1996-03-07' };
  render(<ProfileForm token="t" profile={profile} today="2026-11-30" onSaved={onSaved} />);
  const boxes = ['Day', 'Month', 'Year'].map((name) => screen.getByLabelText(name));
  expect(boxes.map((b) => b.value)).toEqual(['07', '03', '1996']);
  saveHealth.mockClear();
  type('Month', '');
  fireEvent.click(save());
  expect(screen.getByText('Enter your date of birth.')).toBeTruthy();
  expect(saveHealth).not.toHaveBeenCalled();
  type('Month', '4');
  fireEvent.click(save());
  await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1));
  expect(saveHealth.mock.calls[0][1].birthDate).toBe('1996-04-07');
  for (const name of ['Day', 'Month', 'Year']) type(name, '');
  fireEvent.click(save());
  await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(2));
  expect(saveHealth.mock.calls[1][1].birthDate).toBeNull();
});

test('targets a PT set while the form was open show before anything of theirs is changed', async () => {
  const opened = { goal: 'lose', kcalTarget: 1800, activity: 2 };
  const theirs = { goal: 'bulk', kcalTarget: 2600, activity: 2 };
  const says = 'Your targets were changed while this was open.';
  saveHealth.mockClear();
  saveHealth.mockRejectedValueOnce(Object.assign(new Error(says), { status: 409 }));
  getHealth.mockResolvedValueOnce(theirs);
  const onSaved = vi.fn();
  render(<ProfileForm token="t" profile={opened} today="2026-12-27" onSaved={onSaved} />);
  type('Or set your own daily calories', '2000');
  fireEvent.click(save());
  expect(await screen.findByText(says)).toBeTruthy();
  expect(onSaved).not.toHaveBeenCalled();
  expect(screen.getByLabelText('Or set your own daily calories').value).toBe('2600');
  expect(saveHealth.mock.calls[0][2]).toBe(opened);
  // Seen now, so it saves
  fireEvent.click(save());
  await waitFor(() => expect(onSaved).toHaveBeenCalled());
  expect(saveHealth.mock.calls[1][1]).toMatchObject({ goal: 'bulk', kcalTarget: 2600 });
  expect(saveHealth.mock.calls[1][2]).toBe(theirs);
});
