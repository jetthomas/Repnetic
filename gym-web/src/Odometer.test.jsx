import { render } from '@testing-library/react';
import { expect, test } from 'vitest';
import Odometer from './Odometer';

test('digits keep their place from the right, so they roll as the number grows on the left', () => {
  const { container, rerender } = render(
    <p>
      <Odometer text="999" />
    </p>,
  );
  const before = [...container.querySelectorAll('.odo-digit')];
  rerender(
    <p>
      <Odometer text="1,000" />
    </p>,
  );
  const after = [...container.querySelectorAll('.odo-digit')];
  // The real number stays in the page, for copying, screen readers and tests
  expect(container.textContent).toBe('1,000');
  // The last three are the same elements, now rolling from 9 to 0; the 1 is new
  expect(after.slice(1).every((digit, i) => digit === before[i])).toBe(true);
  expect(after.map((digit) => digit.style.getPropertyValue('--d'))).toEqual(['1', '0', '0', '0']);
});
