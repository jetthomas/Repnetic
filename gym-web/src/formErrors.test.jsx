import { act, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { register } from './api';
import { WeightField } from './CalorieFields';
import CreateAccountForm from './CreateAccountForm';
import RoutineEditor from './RoutineEditor';
import TotpField from './TotpField';

vi.mock('./api', () => ({
  register: vi.fn(() => Promise.resolve()),
  serverReady: vi.fn(() => Promise.resolve(80)),
  createRoutine: vi.fn(() => Promise.resolve()),
  updateRoutine: vi.fn(() => Promise.resolve()),
  getExercises: vi.fn(() => Promise.resolve([])),
}));

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

const type = (label, value) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
const pause = () => act(() => vi.advanceTimersByTime(1000));
const shows = (text) => screen.queryByText(text) !== null;

test('sign-up: email and password errors show once typing pauses, and say what to fix', () => {
  render(<CreateAccountForm onBack={vi.fn()} />);
  type('Email address', 'jet@');
  expect(shows('Enter an email address like name@example.com.')).toBe(false);
  pause();
  expect(shows('Enter an email address like name@example.com.')).toBe(true);
  type('Email address', 'jet@example.com');
  expect(shows('Enter an email address like name@example.com.')).toBe(false);

  // The password's rule is two lines, each with a mark of its own
  const lines = () =>
    ['10 characters or more', /^A symbol/].map(
      (text) => screen.getByText(text).closest('li').querySelector('.field-mark').dataset.state,
    );
  expect(lines()).toEqual(['todo', 'todo']);
  type('Password', 'short!');
  expect(lines()).toEqual(['todo', 'ok']);
  expect(shows('6 of 10')).toBe(true);
  pause();
  expect(lines()).toEqual(['bad', 'ok']);
  type('Password', 'longenough1');
  pause();
  expect(lines()).toEqual(['ok', 'bad']);
  type('Password', 'longenough1!');
  expect(lines()).toEqual(['ok', 'ok']);
  type('Password', `${'long'.repeat(32)}!`);
  expect(shows('Use 128 characters or fewer.')).toBe(true);
});

test("a box's mark: a ring while it needs something, a tick once it's right, a ! with its error", () => {
  render(<CreateAccountForm onBack={vi.fn()} />);
  const mark = (label) =>
    screen.getByLabelText(label).labels[0].querySelector('.field-mark').dataset.state;
  expect(mark('Email address')).toBe('todo');
  type('Email address', 'jet@');
  expect(mark('Email address'), 'still typing').toBe('todo');
  pause();
  expect(mark('Email address')).toBe('bad');
  type('Email address', 'jet@example.com');
  expect(mark('Email address')).toBe('ok');
});

test('a box that may stay blank has no mark until something is typed in it', () => {
  function Weight() {
    const [kg, setKg] = useState('');
    return <WeightField id="kg" unit="kg" value={kg} onChange={setKg} />;
  }
  const { container } = render(<Weight />);
  const mark = () => container.querySelector('.field-mark').dataset.state;
  expect(mark()).toBe('none');
  type(/^Weight/, '7');
  pause();
  expect(mark()).toBe('bad');
  type(/^Weight/, '72.5');
  expect(mark()).toBe('ok');
});

test('sign-up: Create account stops on blank names and says so', () => {
  render(<CreateAccountForm onBack={vi.fn()} />);
  type('Email address', 'jet@example.com');
  type('Password', 'longenough1!');
  fireEvent.click(screen.getByRole('button', { name: 'Create account' }));
  expect(shows('Enter your first name.')).toBe(true);
  expect(shows('Enter your last name.')).toBe(true);
  expect(register).not.toHaveBeenCalled();
});

test('sign-up: a date of birth is needed, a real one, and 16 or over; then it is sent', async () => {
  const bad = 'Enter a real date, like 17 05 1990.';
  const young = 'You need to be 16 or over to use Repnetic.';
  render(<CreateAccountForm onBack={vi.fn()} />);
  type('First name', 'Sam');
  type('Last name', 'Lee');
  type('Email address', 'sam@example.com');
  type('Password', 'longenough1!');
  fireEvent.click(screen.getByRole('button', { name: 'Create account' }));
  expect(shows('Enter your date of birth.'), 'blank').toBe(true);
  expect(register).not.toHaveBeenCalled();
  const year = new Date().getFullYear();
  for (const [day, month, y] of [
    ['31', '02', '1990'],
    ['17', '05', '1899'],
    ['17', '05', String(year + 1)],
  ]) {
    type('Day', day);
    type('Month', month);
    type('Year', y);
    pause();
    expect(shows(bad), `${day} ${month} ${y}`).toBe(true);
  }
  // 16 tomorrow: too young, and said at once, as more typing can't fix it
  const tomorrow = new Date();
  tomorrow.setDate(tomorrow.getDate() + 1);
  type('Day', String(tomorrow.getDate()));
  type('Month', String(tomorrow.getMonth() + 1));
  type('Year', String(tomorrow.getFullYear() - 16));
  expect(shows(young)).toBe(true);
  fireEvent.click(screen.getByRole('button', { name: 'Create account' }));
  expect(register).not.toHaveBeenCalled();
  // 16 today is old enough
  const today = new Date();
  type('Day', String(today.getDate()));
  type('Month', String(today.getMonth() + 1));
  type('Year', String(today.getFullYear() - 16));
  expect(shows(young)).toBe(false);
  type('Day', '29');
  type('Month', '2');
  type('Year', '2000');
  expect(shows(bad)).toBe(false);
  await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Create account' })));
  expect(register.mock.calls.at(-1)[4]).toBe('2000-02-29');
});

test('a 2FA code or recovery code that is too short says so once typing pauses', () => {
  function Code() {
    const [code, setCode] = useState('');
    return <TotpField id="code" value={code} onChange={setCode} />;
  }
  render(<Code />);
  type('6-digit code from your authenticator app', '123');
  pause();
  expect(shows('Enter the 6-digit code.')).toBe(true);
  type('6-digit code from your authenticator app', '123456');
  expect(shows('Enter the 6-digit code.')).toBe(false);

  fireEvent.click(screen.getByRole('button', { name: 'Use a recovery code' }));
  type('Recovery code', 'k7mqx');
  pause();
  expect(shows('Enter the 11-character recovery code, like K7MQX-3RHPA.')).toBe(true);
});

test("a routine's targets: too many sets says so at once, 0 reps once typing pauses", () => {
  const routine = {
    id: 1,
    name: 'Push day',
    exercises: [
      { exerciseId: 7, name: 'Bench press', sets: 3, reps: 8, weightKg: null, rir: null },
    ],
  };
  render(
    <RoutineEditor
      token={`x.${btoa(JSON.stringify({ sub: '7' }))}.y`}
      routine={routine}
      onSaved={vi.fn()}
      onDelete={vi.fn()}
      onCancel={vi.fn()}
    />,
  );
  type('Sets', '25');
  expect(shows('Sets must be 1 to 20.')).toBe(true);
  expect(screen.getByLabelText('Sets').getAttribute('aria-invalid')).toBe('true');
  type('Reps', '0');
  expect(shows('Reps must be 1 to 1,000.')).toBe(false);
  pause();
  expect(shows('Reps must be 1 to 1,000.')).toBe(true);
  type('Sets', '4');
  expect(shows('Sets must be 1 to 20.')).toBe(false);
});
