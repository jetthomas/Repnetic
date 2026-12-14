import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { expect, test } from 'vitest';
import Fold from './Fold';

test('a fold starts as asked, and remembers being opened or closed on this device', () => {
  const fold = () =>
    render(
      <Fold name="t" title="Status" note={<span>All up</span>}>
        <p>Inside</p>
      </Fold>,
    ).container.querySelector('details');
  let details = fold();
  expect(details.open, 'closed the first time').toBe(false);
  expect(screen.getByText('All up'), 'its note shows while closed').toBeTruthy();

  details.open = true;
  fireEvent(details, new Event('toggle'));
  expect(localStorage.getItem('fold-t')).toBe('1');
  cleanup();
  details = fold();
  expect(details.open, 'opened again next time').toBe(true);
  localStorage.clear();
});
