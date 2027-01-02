import { render } from '@testing-library/react';
import { expect, test, vi } from 'vitest';
import RoutineText from './RoutineText';
import { PHONE } from './usePhone';

const text = (...names) =>
  render(
    <RoutineText routine={{ name: 'Leg day', exercises: names.map((name) => ({ name })) }} />,
  ).container.querySelector('.row-sub').textContent;

test('a phone shows the first exercise and how many more; a wider screen all of them', () => {
  const on = (phone) =>
    vi.stubGlobal('matchMedia', (q) => ({
      matches: phone && q === PHONE,
      addEventListener() {},
      removeEventListener() {},
    }));
  on(true);
  expect(text('Squat', 'Leg Press', 'Calf Raise')).toBe('Squat and\u00a02\u00a0more');
  expect(text('Squat')).toBe('Squat');
  expect(text()).toBe('Its exercises were deleted.');
  on(false);
  expect(text('Squat', 'Leg Press')).toBe('Squat, Leg Press');
  vi.unstubAllGlobals();
});
