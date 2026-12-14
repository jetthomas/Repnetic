import { render, screen } from '@testing-library/react';
import { expect, test } from 'vitest';
import PrivacyPolicy from './PrivacyPolicy';

test("the policy says what Stripe collects on its own payment page, and links Stripe's policy", () => {
  render(<PrivacyPolicy />);
  expect(screen.getByText(/you give Stripe your card and billing details/)).toBeTruthy();
  expect(screen.getByRole('link', { name: 'privacy policy' }).getAttribute('href')).toBe(
    'https://stripe.com/privacy',
  );
});
