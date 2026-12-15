import { money, priceText } from './plusPrice.js';

// Words for the discount codes pop-up (DiscountCodes.jsx). A code is GET /admin/discounts' shape:
// { code, active, percentOff, duration: 'once' | 'repeating' | 'forever', months, uses, maxUses,
// expiresAt (Unix seconds) }. `now` is in ms, like Date.now(), which it is unless a test gives one

const months = (n) => `${n} ${n === 1 ? 'month' : 'months'}`;
const day = (secs) =>
  new Date(secs * 1000).toLocaleDateString(undefined, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });

// Its badge. Stripe keeps a used-up or past code active, but members can't use it, so say why
export function codeState(c, now = Date.now()) {
  if (c.maxUses != null && c.uses >= c.maxUses) return 'Used up';
  if (c.expiresAt != null && c.expiresAt * 1000 <= now) return 'Ended';
  return c.active ? 'Active' : 'Off';
}

// "20% off for 3 months"
export function whatItGives({ percentOff: p, duration, months: n }) {
  // Made in the Stripe Dashboard for an amount, which this app doesn't make
  if (p == null) return 'Set up in Stripe';
  const free = p === 100;
  if (duration === 'once') return free ? 'First payment free' : `${p}% off the first payment`;
  if (duration === 'repeating')
    return free ? `Free for ${months(n)}` : `${p}% off for ${months(n)}`;
  return free ? 'Free, every payment' : `${p}% off every payment`;
}

// "4 used of 50, until 31 Jan 2027"
export function usesLine(c, now = Date.now()) {
  const used = c.maxUses != null ? `${c.uses} used of ${c.maxUses}` : `${c.uses} used`;
  if (c.expiresAt == null) return used;
  return `${used}, ${c.expiresAt * 1000 > now ? 'until' : 'ended'} ${day(c.expiresAt)}`;
}

// What a member would pay, under the form, from GET /billing/price. Stripe rounds to the cent
export function savingLine(price, percentOff, duration, n) {
  const full = money(price.amount, price.currency);
  const off = money(Math.round((price.amount * (100 - percentOff)) / 100), price.currency);
  if (duration === 'once')
    return `Members pay ${off} instead of ${full} for their first payment, then ${priceText(price)}.`;
  if (duration === 'repeating')
    return `Members pay ${off} instead of ${priceText(price)} for ${months(n)}, then ${full}.`;
  return `Members pay ${off} instead of ${priceText(price)}, for as long as they stay.`;
}

// The end of a picked day (YYYY-MM-DD) on this device, in Unix seconds: the code works all that day
export const endOfDay = (date) => Math.floor(new Date(`${date}T23:59:59`).getTime() / 1000);
