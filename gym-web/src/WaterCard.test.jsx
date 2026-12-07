import { fireEvent, render, screen } from '@testing-library/react';
import { expect, test, vi } from 'vitest';
import { getWater, setWater } from './api';
import { dayKey } from './week';
import WaterCard from './WaterCard';

vi.mock('./api', () => ({ getWater: vi.fn(), setWater: vi.fn(() => Promise.resolve()) }));

const today = dayKey(new Date());
const card = (ml) => {
  getWater.mockResolvedValue({ date: today, ml });
  return render(<WaterCard token="t" date={today} />);
};
const button = (name) => screen.getByRole('button', { name });
// The amount line ("250 of 2,000 ml"): its digits are spans of their own (Odometer.jsx), so the whole line is matched
const amount = (text) =>
  screen.findByText((_, el) => el.tagName === 'P' && el.textContent === text);

test("a tap sends the day's new total, and the card shows it", async () => {
  card(250);
  await amount('250 of 2,000 ml');
  fireEvent.click(button('+500 ml'));
  expect(setWater).toHaveBeenCalledWith('t', today, 750);
  expect(await amount('750 of 2,000 ml')).toBeTruthy();
});

test('the buttons wait for a save, so a quick second tap adds to the new total', async () => {
  let saved;
  setWater.mockImplementationOnce(() => new Promise((resolve) => (saved = resolve)));
  card(0);
  await amount('0 of 2,000 ml');
  fireEvent.click(button('+250 ml'));
  expect(button('+250 ml').disabled).toBe(true);
  saved();
  await amount('250 of 2,000 ml');
  fireEvent.click(button('+250 ml'));
  expect(setWater).toHaveBeenLastCalledWith('t', today, 500);
});

test('− is off at 0 and never goes below it', async () => {
  const { unmount } = card(0);
  await amount('0 of 2,000 ml');
  expect(button('Take off 250 ml').disabled).toBe(true);
  unmount();
  card(100);
  await amount('100 of 2,000 ml');
  fireEvent.click(button('Take off 250 ml'));
  expect(setWater).toHaveBeenLastCalledWith('t', today, 0);
});

test('− takes off the last amount added', async () => {
  card(0);
  await amount('0 of 2,000 ml');
  fireEvent.click(button('+500 ml'));
  await amount('500 of 2,000 ml');
  expect(button('Take off 500 ml').textContent).toBe('−500 ml');
  fireEvent.click(button('Take off 500 ml'));
  expect(setWater).toHaveBeenLastCalledWith('t', today, 0);
});

test('a typed amount is added, then the box clears and − takes it off', async () => {
  card(250);
  await amount('250 of 2,000 ml');
  const box = screen.getByLabelText('Other amount (ml)');
  expect(button('Add').disabled, 'blank').toBe(true);
  fireEvent.change(box, { target: { value: '330' } });
  fireEvent.click(button('Add'));
  expect(setWater).toHaveBeenCalledWith('t', today, 580);
  await amount('580 of 2,000 ml');
  expect(box.value).toBe('');
  expect(button('Take off 330 ml')).toBeTruthy();
});

test('a typed amount over 2,000 ml says so and is not added', async () => {
  card(0);
  await amount('0 of 2,000 ml');
  fireEvent.change(screen.getByLabelText('Other amount (ml)'), { target: { value: '3000' } });
  expect(screen.getByText('Must be 1 to 2,000 ml.')).toBeTruthy();
  expect(button('Add').disabled).toBe(true);
});

test('lb members see fl oz and their own goal', async () => {
  localStorage.setItem('weight-unit', 'lb');
  localStorage.setItem('water-goal-ml', '3000');
  card(473);
  expect(await amount('16 of 101 oz')).toBeTruthy();
  expect(button('+8 oz')).toBeTruthy();
  expect(screen.getByLabelText('Other amount (oz)')).toBeTruthy();
  fireEvent.click(button('+16 oz'));
  expect(setWater).toHaveBeenCalledWith('t', today, 946);
});
