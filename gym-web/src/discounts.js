import { money, priceText } from './plusPrice.js';
import { LOCALE, t } from './text.js';

// Words for the discount codes pop-up (DiscountCodes.jsx). A code is GET /admin/discounts' shape:
// { code, active, percentOff, duration: 'once' | 'repeating' | 'forever', months, uses, maxUses,
// expiresAt (Unix seconds) }. `now` is in ms, like Date.now(), which it is unless a test gives one

const months = (n) => `${n} ${n === 1 ? 'month' : 'months'}`;
const day = (secs) =>
  new Date(secs * 1000).toLocaleDateString(LOCALE, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });

// Its badge. Stripe keeps a used-up or past code active, but members can't use it, so say why
export function codeState(c, now = Date.now()) {
  if (c.maxUses != null && c.uses >= c.maxUses) return t('discounts.usedUp');
  if (c.expiresAt != null && c.expiresAt * 1000 <= now) return t('discounts.ended');
  return c.active ? t('discounts.active') : t('discounts.off');
}

// "20% off for 3 months"
export function whatItGives({ percentOff: p, duration, months: n }) {
  // Made in the Stripe Dashboard for an amount, which this app doesn't make
  if (p == null) return t('discounts.setUpInStripe');
  const free = p === 100;
  if (duration === 'once')
    return free
      ? t('discounts.firstPaymentFree')
      : t('discounts.offTheFirstPayment', { percent: p });
  if (duration === 'repeating')
    return free
      ? t('discounts.freeFor', { months: months(n) })
      : t('discounts.offFor', { percent: p, months: months(n) });
  return free ? t('discounts.freeEveryPayment') : t('discounts.offEveryPayment', { percent: p });
}

// "4 used of 50, until 31 Jan 2027"
export function usesLine(c, now = Date.now()) {
  const used =
    c.maxUses != null
      ? t('discounts.usedOf', { uses: c.uses, max: c.maxUses })
      : t('discounts.used', { uses: c.uses });
  if (c.expiresAt == null) return used;
  return `${used}, ${c.expiresAt * 1000 > now ? 'until' : 'ended'} ${day(c.expiresAt)}`;
}

// What a member would pay, under the form, from GET /billing/price. Stripe rounds to the cent
export function savingLine(price, percentOff, duration, n) {
  const full = money(price.amount, price.currency);
  const off = money(Math.round((price.amount * (100 - percentOff)) / 100), price.currency);
  if (duration === 'once')
    return t('discounts.membersPayInsteadOfFor', { off, price: full, later: priceText(price) });
  if (duration === 'repeating')
    return t('discounts.membersPayInsteadOfFor2', {
      off,
      later: priceText(price),
      months: months(n),
      price: full,
    });
  return t('discounts.membersPayInsteadOfFor3', { off, later: priceText(price) });
}

// The end of a picked day (YYYY-MM-DD) on this device, in Unix seconds: the code works all that day
export const endOfDay = (date) => Math.floor(new Date(`${date}T23:59:59`).getTime() / 1000);
