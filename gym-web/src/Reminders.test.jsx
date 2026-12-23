import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { getReminders, putReminders } from './api';
import { turnOffReminders, turnOnPush } from './push';
import Reminders from './Reminders';

vi.mock('./api', () => ({ getReminders: vi.fn(), putReminders: vi.fn() }));
vi.mock('./push', () => ({ turnOffReminders: vi.fn(), turnOnPush: vi.fn() }));

const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
const OFF = { train: null, weigh: null };
beforeEach(() => {
  getReminders.mockResolvedValue(OFF);
  putReminders.mockResolvedValue();
  vi.stubGlobal('Notification', { permission: 'granted' });
});
afterEach(() => vi.unstubAllGlobals());

const card = async (props) => {
  await act(async () => {
    render(<Reminders token="t" unit="kg" push="off" onPush={vi.fn()} {...props} />);
  });
};
const tap = (role, name) => act(async () => fireEvent.click(screen.getByRole(role, { name })));
const saved = () => putReminders.mock.lastCall[1];

test('both start off; turning one on asks for notifications, then saves its days and time', async () => {
  await card();
  const train = () => screen.getByRole('switch', { name: /^Remind me to train/ });
  const weigh = () => screen.getByRole('switch', { name: /^Remind me to weigh in/ });
  expect([train().checked, weigh().checked]).toEqual([false, false]);
  await tap('switch', /^Remind me to train/);
  expect(turnOnPush).toHaveBeenCalledWith('t', true);
  expect(saved()).toEqual({ train: { days: '135', hour: 18 }, weigh: null, zone, lb: false });

  await tap('button', 'Tuesday');
  await tap('button', 'Friday');
  expect(saved().train.days).toBe('123');
  await act(async () =>
    fireEvent.change(screen.getByLabelText('Time to be reminded to train'), {
      target: { value: '6' },
    }),
  );
  expect(saved().train).toEqual({ days: '123', hour: 6 });

  // The last day taken off turns it off, and with nothing left on, so do this phone's notifications
  await tap('button', 'Monday');
  await tap('button', 'Tuesday');
  expect(turnOffReminders).not.toHaveBeenCalled();
  await tap('button', 'Wednesday');
  expect(saved().train).toBeNull();
  expect(train().checked).toBe(false);
  expect(turnOffReminders).toHaveBeenCalledWith('t');
});

test('days tapped faster than they save all count', async () => {
  getReminders.mockResolvedValue({ train: { days: '1', hour: 18 }, weigh: null });
  await card();
  let done;
  putReminders.mockReturnValueOnce(new Promise((resolve) => (done = resolve)));
  await tap('button', 'Tuesday');
  await tap('button', 'Wednesday');
  await tap('button', 'Thursday');
  await act(async () => done());
  expect(saved().train.days).toBe('1234');
  expect(putReminders).toHaveBeenCalledTimes(2);
});

test('a no to the browser, or a save that fails, leaves the switch off', async () => {
  await card();
  const weigh = () => screen.getByRole('switch', { name: /^Remind me to weigh in/ });
  Notification.permission = 'default';
  await tap('switch', /^Remind me to weigh in/);
  expect([weigh().checked, putReminders.mock.calls.length]).toEqual([false, 0]);
  Notification.permission = 'granted';
  putReminders.mockRejectedValueOnce(new Error('No connection.'));
  await tap('switch', /^Remind me to weigh in/);
  expect(weigh().checked).toBe(false);
  screen.getByText('No connection.');
});

test('where notifications are blocked it says so, and one already on can still be turned off', async () => {
  getReminders.mockResolvedValue({ train: { days: '1', hour: 18 }, weigh: null });
  await card({ push: 'blocked', off: 'Blocked in your phone’s Settings' });
  screen.getByText('Blocked in your phone’s Settings');
  expect(screen.getByRole('switch', { name: /weigh in/ }).disabled).toBe(true);
  await tap('switch', /^Remind me to train/);
  expect(saved().train).toBeNull();
});
