import { act, render, screen } from '@testing-library/react';
import { beforeEach, expect, test, vi } from 'vitest';
import { getPlusPrice } from './api';
import { forgetLoads } from './useLoad';
import Welcome from './Welcome';

vi.mock('./api', () => ({ getPlusPrice: vi.fn() }));
beforeEach(forgetLoads);

const plan = () => screen.getByRole('heading', { name: 'Plus' }).parentElement;

test("the Plus card has Stripe's price", async () => {
  getPlusPrice.mockResolvedValue({
    amount: 1250,
    currency: 'aud',
    interval: 'month',
    intervalCount: 1,
  });
  await act(async () => render(<Welcome />));
  expect(plan().querySelector('.plan-price').textContent).toMatch(/^A?\$12\.50 a month$/);
});

test('with the server down it says when the price shows, and the rest is still there', async () => {
  getPlusPrice.mockRejectedValue(new Error('down'));
  await act(async () => render(<Welcome />));
  expect(plan().querySelector('.plan-price').textContent).toBe(
    'You’ll see the price before you pay.',
  );
  expect(screen.getByText('Scan a barcode to add a food')).toBeTruthy();
});
