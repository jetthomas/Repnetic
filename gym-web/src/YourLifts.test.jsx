import { fireEvent, render, screen } from '@testing-library/react';
import { expect, test, vi } from 'vitest';
import YourLifts from './YourLifts';

vi.mock('./api', () => ({ getPlusPrice: vi.fn(() => Promise.resolve()) }));

// 16 Mondays, the last one 21 December 2026
const weeks = Array.from({ length: 16 }, (_, i) => ({
  week: new Date(Date.UTC(2026, 8, 7 + i * 7)).toISOString().slice(0, 10),
}));
const lift = (name, ...last) => ({
  name,
  est1rmKg: [...Array(16 - last.length).fill(null), ...last],
});
const show = (lifts, more) =>
  render(
    <YourLifts
      token="t"
      plus
      insights={{ data: lifts === undefined ? undefined : { weeks, lifts }, error: '', ...more }}
    />,
  );
const now = () => document.querySelector('.lift-now').textContent;

test('the lift done most is shown, a tapped week says its own, and a row switches lift', () => {
  const months = new Date(2026, 9, 5).toLocaleDateString(undefined, { month: 'short' });
  show([lift('Bench press', 94, ...Array(10).fill(96), 102), lift('Squat', 124, null, 120)]);
  expect(now()).toBe('102 kg Up 8 kg in 12 weeks');
  const chart = document.querySelector('.lift-chart');
  chart.getBoundingClientRect = () => ({ left: 0, width: 300 });
  const tap = (clientX) => fireEvent.pointerUp(chart, { clientX, pointerType: 'touch' });
  tap(4);
  expect(now()).toContain('94 kg Week of ');
  expect(now()).toContain(months);
  tap(4);
  expect(now(), 'the same week again puts it back').toBe('102 kg Up 8 kg in 12 weeks');
  const squat = screen.getByRole('button', { name: /^Squat/ });
  expect(squat.getAttribute('aria-pressed')).toBe('false');
  fireEvent.click(squat);
  expect(squat.getAttribute('aria-pressed')).toBe('true');
  expect(now()).toBe('120 kg Down 4 kg in 3 weeks');
  tap(280); // the middle week has nothing: the nearest that does
  expect(now()).toMatch(/^12[04] kg Week of/);
});

test('nothing to draw yet, a failed load, and no Plus each say what to do', () => {
  const { unmount } = show([lift('Bench press', 100)]);
  expect(screen.getByText(/in 2 different weeks/)).toBeTruthy();
  unmount();
  const reload = vi.fn();
  const failed = show(undefined, { error: 'no', reload });
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
  expect(reload).toHaveBeenCalled();
  failed.unmount();
  show(null);
  expect(screen.getByText('This chart is part of Repnetic Plus.')).toBeTruthy();
});
