import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { expect, test, vi } from 'vitest';
import { deleteWeight, getWeights, logWeight } from './api';
import { addDays, dayKey } from './week';
import WeightCard from './WeightCard';

vi.mock('./api', () => ({ deleteWeight: vi.fn(), getWeights: vi.fn(), logWeight: vi.fn() }));

const today = dayKey(new Date());
const weighedOn = (...days) =>
  getWeights.mockResolvedValue(days.map((day, i) => ({ date: day, kg: 80 - i })));
const card = (props) => render(<WeightCard token="t" date={today} isToday {...props} />);

test("with the default of every day, today's weigh-in is due until it's logged", async () => {
  weighedOn(addDays(today, -1));
  card();
  expect(await screen.findByText('Weigh-in due today, every day')).toBeTruthy();
});

test('every 3 days: the card says when the next weigh-in is, and once it has come', async () => {
  localStorage.setItem('weigh-in-every', '3');
  weighedOn(addDays(today, -5), addDays(today, -1));
  const { unmount } = card();
  expect(await screen.findByText(/^Next weigh-in .*, every 3 days$/)).toBeTruthy();
  unmount();
  weighedOn(addDays(today, -3));
  card();
  expect(await screen.findByText('Weigh-in due today, every 3 days')).toBeTruthy();
});

test('another day, or before any weigh-in, there is no due line', async () => {
  weighedOn(addDays(today, -5));
  const { unmount } = card({ date: addDays(today, -2), isToday: false });
  await screen.findByText(/Weight on/);
  expect(screen.queryByText(/Weigh-in due|Next weigh-in/)).toBeNull();
  unmount();
  weighedOn();
  card();
  await screen.findByText(/two different days/);
  expect(screen.queryByText(/Weigh-in due|Next weigh-in/)).toBeNull();
});

test("a weight the API won't take shows why, and isn't logged", async () => {
  weighedOn();
  card();
  const box = await screen.findByLabelText("Today's weight (kg)");
  fireEvent.change(box, { target: { value: '600' } });
  fireEvent.blur(box);
  expect(screen.getByText('Weight must be 20 to 500 kg.')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Log' }));
  expect(logWeight).not.toHaveBeenCalled();
});

test('a logged weight shows at once; if the save fails it goes, and the number is back in the box', async () => {
  let fail;
  logWeight.mockReturnValueOnce(new Promise((_, reject) => (fail = reject)));
  weighedOn(addDays(today, -3));
  card();
  const box = await screen.findByLabelText("Today's weight (kg)");
  fireEvent.change(box, { target: { value: '78' } });
  fireEvent.click(screen.getByRole('button', { name: 'Log' }));
  expect(screen.getByText(/^Down 2 kg since/)).toBeTruthy();
  await act(async () => fail(new Error("Couldn't connect.")));
  expect(screen.queryByText(/^Down 2 kg since/)).toBeNull();
  expect(box.value).toBe('78');
  expect(screen.getByText("Couldn't connect.")).toBeTruthy();
});

test('Log waits for the weigh-ins to load, so a failed save has a list to go back to', async () => {
  let loaded;
  getWeights.mockReturnValueOnce(new Promise((r) => (loaded = r)));
  card();
  fireEvent.change(screen.getByLabelText("Today's weight (kg)"), { target: { value: '78' } });
  expect(screen.getByRole('button', { name: 'Log' }).disabled).toBe(true);
  await act(async () => loaded([]));
  expect(screen.getByRole('button', { name: 'Log' }).disabled).toBe(false);
});

test("a failed save doesn't put its number back once another day is showing", async () => {
  let fail;
  logWeight.mockReturnValueOnce(new Promise((_, reject) => (fail = reject)));
  weighedOn();
  const { rerender } = card();
  fireEvent.change(await screen.findByLabelText("Today's weight (kg)"), {
    target: { value: '78' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Log' }));
  const yesterday = addDays(today, -1);
  rerender(<WeightCard token="t" date={yesterday} isToday={false} />);
  await act(async () => fail(new Error("Couldn't connect.")));
  expect(screen.getByLabelText(/^Weight on/).value).toBe('');
});

test('the trend still draws when a failed save takes off the weigh-in being pointed at', async () => {
  let fail;
  logWeight.mockReturnValueOnce(new Promise((_, reject) => (fail = reject)));
  weighedOn(addDays(today, -5), addDays(today, -3));
  const { container } = card();
  fireEvent.change(await screen.findByLabelText("Today's weight (kg)"), {
    target: { value: '78' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Log' }));
  const plot = container.querySelector('.trend-plot');
  plot.getBoundingClientRect = () => ({ left: 0, width: 100 });
  fireEvent.pointerMove(plot, { clientX: 100 }); // today's, the one being saved
  await act(async () => fail(new Error("Couldn't connect.")));
  expect(container.querySelector('.trend-readout').textContent).toMatch(/^79 kg/);
});

test('the Log button pulses once the weight is saved, not while it saves', async () => {
  let save;
  logWeight.mockReturnValueOnce(new Promise((resolve) => (save = resolve)));
  weighedOn(addDays(today, -3));
  card();
  fireEvent.change(await screen.findByLabelText("Today's weight (kg)"), {
    target: { value: '78' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Log' }));
  const button = screen.getByRole('button', { name: 'Saving…' });
  expect(button.classList.contains('pulse')).toBe(false);
  await act(async () => save());
  expect(button.classList.contains('pulse')).toBe(true);
});

test('a wrong weigh-in is taken out after a yes, and comes back if the API could not', async () => {
  const days = [-4, -3, -2, -1].map((n) => addDays(today, n)); // 80, 79, 78, 77 kg
  weighedOn(...days);
  card();
  expect(await screen.findAllByRole('button', { name: /^Remove/ })).toHaveLength(3);
  fireEvent.click(screen.getByRole('button', { name: 'Show all weigh-ins' }));
  const removeButton = () => screen.queryByRole('button', { name: /^Remove 80 kg on/ });
  const yes = () =>
    fireEvent.click(
      within(screen.getByRole('dialog', { name: 'Remove 80 kg?' })).getByRole('button', {
        name: 'Remove',
      }),
    );
  let fail;
  deleteWeight.mockReturnValueOnce(new Promise((_, reject) => (fail = reject)));
  fireEvent.click(removeButton());
  expect(deleteWeight).not.toHaveBeenCalled();
  yes();
  expect(deleteWeight).toHaveBeenCalledWith('t', days[0]);
  expect(removeButton()).toBeNull();
  await act(async () => fail(new Error("Couldn't connect.")));
  expect(removeButton()).toBeTruthy();
  expect(screen.getByText("Couldn't connect.")).toBeTruthy();
  deleteWeight.mockResolvedValueOnce();
  getWeights.mockResolvedValue([{ date: days[3], kg: 77 }]);
  fireEvent.click(removeButton());
  await act(async () => yes());
  expect(removeButton()).toBeNull();
});
