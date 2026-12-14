import { fireEvent, render, screen } from '@testing-library/react';
import { expect, test } from 'vitest';
import PolicyLink from './PolicyLink';

// The sign-up form stays open under the policy, so nothing typed into it is lost
test('a policy link opens the page in a pop-up, not a new page, and Close shuts it', () => {
  render(
    <form>
      <input aria-label="First name" defaultValue="Mia" />
      <p>
        <PolicyLink page="terms">Terms</PolicyLink>
      </p>
    </form>,
  );
  const link = screen.getByRole('link', { name: 'Terms' });
  expect(link.getAttribute('href')).toBe('/terms');
  expect(fireEvent.click(link)).toBe(false); // the browser doesn't follow it
  expect(screen.getByRole('heading', { name: 'Your health comes first' })).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Close' }));
  expect(screen.queryByRole('heading', { name: 'Your health comes first' })).toBeNull();
  expect(screen.getByLabelText('First name').value).toBe('Mia');
});

test("the Terms' link to the privacy policy shows it in the same pop-up", () => {
  render(<PolicyLink page="terms">Terms</PolicyLink>);
  fireEvent.click(screen.getByRole('link', { name: 'Terms' }));
  expect(fireEvent.click(screen.getByRole('link', { name: 'privacy policy' }))).toBe(false);
  expect(screen.getByRole('heading', { name: 'Privacy policy' })).toBeTruthy();
  expect(screen.getByRole('heading', { name: 'The short version' })).toBeTruthy();
});
