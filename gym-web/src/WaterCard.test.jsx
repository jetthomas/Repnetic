import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { expect, test, vi } from 'vitest';
import { addWater, getWater } from './api';
import { addDays, dayKey } from './week';
import WaterCard from './WaterCard';

// What the server has for the day: each amount goes on top of it
let server = 0;
const add = (_t, date, by) => {
  server = Math.max(0, server + by);
  return Promise.resolve({ date, ml: server });
};
vi.mock('./api', () => ({ getWater: vi.fn(), addWater: vi.fn((...args) => add(...args)) }));

const today = dayKey(new Date());
const card = (ml) => {
  server = ml;
  getWater.mockResolvedValue({ date: today, ml });
  return render(<WaterCard token="t" date={today} />);
};
const button = (name) => screen.getByRole('button', { name });
const openOther = () => fireEvent.click(button('Add another amount'));
// The amount line ("250 of 2,000 ml"): its digits are spans of their own (Odometer.jsx), so the whole line is matched
const amount = (text) =>
  screen.findByText((_, el) => el.tagName === 'P' && el.textContent === text);

test("a tap shows the day's new total at once, and sends what was added", async () => {
  card(250);
  await amount('250 of 2,000 ml');
  fireEvent.click(button('+500 ml'));
  expect(await amount('750 of 2,000 ml')).toBeTruthy();
  await waitFor(() => expect(addWater).toHaveBeenCalledWith('t', today, 500));
});

test('quick taps all show at once, and are saved one after another in the order tapped', async () => {
  let saved;
  addWater.mockImplementationOnce(() => new Promise((resolve) => (saved = resolve)));
  card(0);
  await amount('0 of 2,000 ml');
  fireEvent.click(button('+250 ml'));
  fireEvent.click(button('+250 ml'));
  expect(await amount('500 of 2,000 ml')).toBeTruthy();
  await waitFor(() => expect(addWater).toHaveBeenCalledTimes(1)); // the second waits for the first
  // Its answer doesn't count the second tap yet, so it isn't shown
  server = 250;
  await act(async () => saved({ date: today, ml: 250 }));
  expect(addWater).toHaveBeenCalledTimes(2);
  expect(addWater).toHaveBeenLastCalledWith('t', today, 250);
  expect(await amount('500 of 2,000 ml')).toBeTruthy();
});

test('water added on another device since is kept, and shows after a tap here', async () => {
  card(0);
  await amount('0 of 2,000 ml');
  server = 1000; // the other device
  fireEvent.click(button('+250 ml'));
  expect(await amount('1,250 of 2,000 ml')).toBeTruthy();
  expect(server).toBe(1250);
});

test('a failed save puts the total back, says why, and drops the taps queued behind it', async () => {
  let fail;
  addWater.mockImplementationOnce(() => new Promise((_, reject) => (fail = reject)));
  card(100);
  await amount('100 of 2,000 ml');
  fireEvent.click(button('+250 ml'));
  fireEvent.click(button('+250 ml'));
  await amount('600 of 2,000 ml');
  await act(async () => fail(new Error("Couldn't connect.")));
  expect(await amount('100 of 2,000 ml')).toBeTruthy();
  expect(screen.getByText("Couldn't connect.")).toBeTruthy();
  expect(addWater).toHaveBeenCalledTimes(1);
});

test('− is off at 0 and never goes below it', async () => {
  const { unmount } = card(0);
  await amount('0 of 2,000 ml');
  expect(button('Take off 250 ml').disabled).toBe(true);
  unmount();
  card(100);
  await amount('100 of 2,000 ml');
  fireEvent.click(button('Take off 250 ml'));
  await waitFor(() => expect(addWater).toHaveBeenLastCalledWith('t', today, -250));
  expect(await amount('0 of 2,000 ml')).toBeTruthy();
});

test('− takes off the last amount added', async () => {
  card(0);
  await amount('0 of 2,000 ml');
  fireEvent.click(button('+500 ml'));
  await amount('500 of 2,000 ml');
  expect(button('Take off 500 ml').textContent).toBe('−500 ml');
  fireEvent.click(button('Take off 500 ml'));
  await waitFor(() => expect(addWater).toHaveBeenLastCalledWith('t', today, -500));
});

test('a typed amount is added, then the box clears and − takes it off', async () => {
  card(250);
  await amount('250 of 2,000 ml');
  expect(screen.queryByLabelText('Other amount (ml)'), 'closed until asked for').toBeNull();
  openOther();
  const box = screen.getByLabelText('Other amount (ml)');
  expect(button('Add').disabled, 'blank').toBe(true);
  fireEvent.change(box, { target: { value: '330' } });
  fireEvent.click(button('Add'));
  await waitFor(() => expect(addWater).toHaveBeenCalledWith('t', today, 330));
  await amount('580 of 2,000 ml');
  expect(box.value).toBe('');
  expect(button('Take off 330 ml')).toBeTruthy();
});

test('a typed amount over 2,000 ml says so and is not added', async () => {
  card(0);
  await amount('0 of 2,000 ml');
  openOther();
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
  openOther();
  expect(screen.getByLabelText('Other amount (oz)')).toBeTruthy();
  fireEvent.click(button('+16 oz'));
  await waitFor(() => expect(addWater).toHaveBeenCalledWith('t', today, 473));
});

test("a failed save on one day doesn't drop another day's tap queued behind it", async () => {
  const yesterday = addDays(today, -1);
  let fail;
  addWater.mockImplementationOnce(() => new Promise((_, reject) => (fail = reject)));
  server = 0;
  getWater.mockImplementation((_t, date) => Promise.resolve({ date, ml: 0 }));
  const { rerender } = render(<WaterCard token="t" date={yesterday} />);
  await amount('0 of 2,000 ml');
  fireEvent.click(button('+250 ml')); // yesterday's save hangs, then fails
  rerender(<WaterCard token="t" date={today} />);
  await amount('0 of 2,000 ml');
  fireEvent.click(button('+250 ml')); // today's waits behind it
  await act(async () => fail(new Error("Couldn't connect.")));
  await waitFor(() => expect(addWater).toHaveBeenLastCalledWith('t', today, 250));
  expect(await amount('250 of 2,000 ml')).toBeTruthy();
});

test('a quick-add button pulses once its save goes through, not on the tap', async () => {
  let saved;
  addWater.mockImplementationOnce(() => new Promise((resolve) => (saved = resolve)));
  card(0);
  await amount('0 of 2,000 ml');
  fireEvent.click(button('+250 ml'));
  await waitFor(() => expect(addWater).toHaveBeenCalledTimes(1));
  expect(button('+250 ml').classList.contains('pulse'), 'not while it saves').toBe(false);
  await act(async () => saved({ date: today, ml: 250 }));
  expect(button('+250 ml').classList.contains('pulse')).toBe(true);
  expect(button('+500 ml').classList.contains('pulse')).toBe(false);
});

test('a failed save pulses nothing, nor the tap dropped behind it', async () => {
  let fail;
  addWater.mockImplementationOnce(() => new Promise((_, reject) => (fail = reject)));
  card(0);
  await amount('0 of 2,000 ml');
  fireEvent.click(button('+250 ml'));
  fireEvent.click(button('+500 ml')); // queued behind it, then dropped
  await waitFor(() => expect(addWater).toHaveBeenCalledTimes(1));
  await act(async () => fail(new Error("Couldn't connect.")));
  expect(button('+250 ml').classList.contains('pulse')).toBe(false);
  expect(button('+500 ml').classList.contains('pulse')).toBe(false);
});
