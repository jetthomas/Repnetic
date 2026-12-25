import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, expect, test, vi } from 'vitest';
import { createDiscount, getDiscounts, turnOffDiscount } from './api';
import DiscountCodes from './DiscountCodes';

vi.mock('./api', () => ({
  getDiscounts: vi.fn(),
  createDiscount: vi.fn(),
  turnOffDiscount: vi.fn(() => Promise.resolve()),
  getPlusPrice: vi.fn(async () => ({
    amount: 999,
    currency: 'aud',
    interval: 'month',
    intervalCount: 1,
  })),
}));

const SUMMER = {
  id: 'promo_summer',
  code: 'SUMMER20',
  active: true,
  percentOff: 20,
  duration: 'repeating',
  months: 3,
  uses: 4,
  maxUses: 50,
  expiresAt: null,
};
const GYMBUDDY = { ...SUMMER, id: 'promo_buddy', code: 'GYMBUDDY', active: false, maxUses: null };

beforeEach(() => getDiscounts.mockResolvedValue([SUMMER, GYMBUDDY]));

// Opens the pop-up from Overview's card
async function open() {
  render(<DiscountCodes token="t" />);
  fireEvent.click(await screen.findByRole('button', { name: /Discount codes/ }));
  return screen.getByRole('dialog', { name: 'Discount codes' });
}
const row = (code) => screen.getByText(code).closest('li');

test('the card counts the codes members can use, and opens them in a pop-up', async () => {
  render(<DiscountCodes token="t" />);
  const card = await screen.findByRole('button', { name: /Discount codes/ });
  await within(card).findByText('1 active');
  expect(screen.queryByRole('dialog')).toBeNull();

  fireEvent.click(card);
  within(row('SUMMER20')).getByText('Active');
  within(row('SUMMER20')).getByText('20% off for 3 months');
  within(row('SUMMER20')).getByText('4 used of 50');
  within(row('GYMBUDDY')).getByText('Off');
  // A code members can't use has nothing to copy or turn off
  expect(within(row('GYMBUDDY')).queryByRole('button')).toBeNull();

  fireEvent.click(screen.getByRole('button', { name: 'Done' }));
  expect(screen.queryByRole('dialog')).toBeNull();
});

test('codes still loading: no New code yet', async () => {
  getDiscounts.mockReturnValueOnce(new Promise(() => {}));
  render(<DiscountCodes token="t" />);
  fireEvent.click(screen.getByRole('button', { name: /Discount codes/ }));
  screen.getByRole('dialog', { name: 'Discount codes' });
  expect(screen.queryByRole('button', { name: 'New code' })).toBeNull();
});

test('no codes yet', async () => {
  getDiscounts.mockResolvedValue([]);
  await open();
  await screen.findByText(/No codes yet/);
  within(screen.getByRole('button', { name: /Discount codes/ })).getByText('None yet');
});

test('a new code goes to Stripe as typed, and shows at the top', async () => {
  createDiscount.mockResolvedValue({ ...SUMMER, id: 'promo_new', code: 'SPRING15', uses: 0 });
  await open();
  fireEvent.click(screen.getByRole('button', { name: 'New code' }));
  fireEvent.change(screen.getByLabelText('Code'), { target: { value: 'spring15' } });
  expect(screen.getByLabelText('Code').value).toBe('SPRING15');
  fireEvent.change(screen.getByLabelText('Percent off'), { target: { value: '20' } });
  fireEvent.click(screen.getByLabelText('Some months'));
  fireEvent.change(screen.getByLabelText('Months'), { target: { value: '3' } });
  fireEvent.change(screen.getByLabelText('Most uses (optional)'), { target: { value: '50' } });
  await screen.findByText(
    /^Members pay A?\$7\.99 instead of A?\$9\.99 a month for 3 months, then A?\$9\.99\.$/,
  );

  fireEvent.click(screen.getByRole('button', { name: 'Make code' }));
  await screen.findByText('Made just now.');
  expect(createDiscount).toHaveBeenCalledWith('t', {
    code: 'SPRING15',
    percentOff: 20,
    duration: 'repeating',
    months: 3,
    maxUses: 50,
    expiresAt: null,
  });
  expect(screen.getAllByRole('listitem')[0].textContent).toMatch(/^SPRING15/);
});

test("a code that's in use is said under the Code box", async () => {
  createDiscount.mockRejectedValue(
    Object.assign(new Error('SUMMER20 is already a code. Pick another.'), { status: 409 }),
  );
  await open();
  fireEvent.click(screen.getByRole('button', { name: 'New code' }));
  const box = screen.getByLabelText('Code');
  fireEvent.change(box, { target: { value: 'SUMMER20' } });
  fireEvent.blur(box);
  fireEvent.change(screen.getByLabelText('Percent off'), { target: { value: '10' } });
  fireEvent.click(screen.getByRole('button', { name: 'Make code' }));
  await waitFor(() => expect(box.getAttribute('aria-invalid')).toBe('true'));
  expect(document.getElementById('discount-code-error').textContent).toBe(
    'SUMMER20 is already a code. Pick another.',
  );

  // Typing another one clears it
  fireEvent.change(box, { target: { value: 'SUMMER21' } });
  expect(box.getAttribute('aria-invalid')).toBe('false');
});

test('turning a code off asks first, then marks it Off', async () => {
  await open();
  fireEvent.click(within(row('SUMMER20')).getByRole('button', { name: 'More for SUMMER20' }));
  fireEvent.click(screen.getByRole('button', { name: 'Turn off' }));
  screen.getByText('Turn off SUMMER20?');
  expect(turnOffDiscount).not.toHaveBeenCalled();

  fireEvent.click(screen.getAllByRole('button', { name: 'Turn off' }).at(-1));
  await within(row('SUMMER20')).findByText('Turned off.');
  expect(turnOffDiscount).toHaveBeenCalledWith('t', 'promo_summer');
  within(row('SUMMER20')).getByText('Off');
});
