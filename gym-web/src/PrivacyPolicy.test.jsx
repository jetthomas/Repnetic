import { render, screen } from '@testing-library/react';
import { expect, test } from 'vitest';
import PrivacyPolicy from './PrivacyPolicy';
import Terms from './Terms';

test("the policy says what Stripe collects on its own payment page, and links Stripe's policy", () => {
  render(<PrivacyPolicy />);
  expect(screen.getByText(/you give Stripe your card and billing details/)).toBeTruthy();
  expect(screen.getByRole('link', { name: 'privacy policy' }).getAttribute('href')).toBe(
    'https://stripe.com/privacy',
  );
});

test('the policy says marketing emails need a yes, and how to stop them', () => {
  render(<PrivacyPolicy />);
  expect(screen.getByText(/We send you marketing emails only if you say yes/)).toBeTruthy();
  expect(
    screen.getByText(/only if you say yes to them when you sign up or in Account/),
  ).toBeTruthy();
  expect(screen.getByText(/We'll stop within 5 working days/)).toBeTruthy();
});

test("the policy and the terms name the browser tab while they're open", () => {
  const { unmount } = render(<PrivacyPolicy />);
  expect(document.title).toBe('Privacy policy | Repnetic');
  unmount();
  expect(document.title).toBe('Repnetic');
  render(<Terms />);
  expect(document.title).toBe('Terms | Repnetic');
});
