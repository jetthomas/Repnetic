import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { priceText } from './plusPrice';
import UpgradeDialog from './UpgradeDialog';

vi.mock('./api', () => ({
  getPlusPrice: vi.fn(async () => ({
    amount: 999,
    currency: 'aud',
    interval: 'month',
    intervalCount: 1,
  })),
  startCheckout: vi.fn(),
}));

describe('priceText', () => {
  it('reads as money and how often', () => {
    const p = { amount: 999, currency: 'aud', interval: 'month', intervalCount: 1 };
    expect(priceText(p)).toBe('$9.99 a month');
    expect(priceText({ ...p, amount: 9900, interval: 'year' })).toBe('$99 a year');
    expect(priceText({ ...p, amount: 2500, intervalCount: 3 })).toBe('$25 every 3 months');
  });
});

describe('UpgradeDialog', () => {
  it('shows the price, the renewal and the terms before payment', async () => {
    render(<UpgradeDialog token="t" onClose={() => {}} />);
    await screen.findByText('$9.99 a month');
    screen.getByText(/Renews each month until you cancel/);
    screen.getByText('Have a discount code? Enter it on the next page.');
    expect(screen.getByRole('link', { name: 'Terms' }).getAttribute('href')).toBe('/terms');
    expect(document.activeElement.textContent).toBe('Not now');
  });
});
