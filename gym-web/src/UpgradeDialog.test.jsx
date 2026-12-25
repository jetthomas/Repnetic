import { act, fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { getPlusPrice, startCheckout } from './api';
import { priceText } from './plusPrice';
import UpgradeDialog from './UpgradeDialog';

vi.mock('./api', () => ({
  getPlusPrice: vi.fn(async () => ({
    amount: 999,
    currency: 'aud',
    interval: 'month',
    intervalCount: 1,
  })),
  startCheckout: vi.fn(() => new Promise(() => {})), // leaves for Stripe
}));

describe('priceText', () => {
  it('reads as money and how often', () => {
    const p = { amount: 999, currency: 'aud', interval: 'month', intervalCount: 1 };
    // "A$9.99" unless the phone or computer is set to Australia
    const text = (price) => priceText(price).replace('A$', '$');
    expect(text(p)).toBe('$9.99 a month');
    expect(text({ ...p, amount: 9900, interval: 'year' })).toBe('$99 a year');
    expect(text({ ...p, amount: 2500, intervalCount: 3 })).toBe('$25 every 3 months');
  });
});

describe('UpgradeDialog', () => {
  it('shows the price, the renewal and the terms before payment', async () => {
    render(<UpgradeDialog token="t" onClose={() => {}} />);
    await screen.findByText(/^A?\$9\.99 a month$/);
    screen.getByText(/Renews each month until you cancel/);
    screen.getByText('Have a discount code? Enter it on the next page.');
    expect(screen.getByRole('link', { name: 'Terms' }).getAttribute('href')).toBe('/terms');
    expect(document.activeElement.textContent).toBe('Not now');
  });

  it('with a yearly price too, monthly is picked first and the terms follow the pick', async () => {
    const price = { amount: 999, currency: 'aud', interval: 'month', intervalCount: 1 };
    getPlusPrice.mockResolvedValueOnce({
      ...price,
      yearly: { ...price, amount: 7900, interval: 'year' },
    });
    render(<UpgradeDialog token="t" onClose={() => {}} />);
    const month = await screen.findByRole('radio', { name: /^A?\$9\.99 a month/ });
    expect(month.checked).toBe(true);
    const pay = () =>
      act(async () => fireEvent.click(screen.getByRole('button', { name: 'Continue to payment' })));
    screen.getByText(/^Works out at A?\$6\.58 a month$/);
    fireEvent.click(screen.getByRole('radio', { name: /^A?\$79 a year/ }));
    screen.getByText(/Renews each year until you cancel/);
    await pay();
    expect(startCheckout).toHaveBeenCalledWith('t', true);
  });
});
