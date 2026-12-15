// "$9.99", from an amount in cents and a currency code.
// shortcut: amount / 100 assumes a currency with cents (AUD, USD); fine unless Plus is sold in yen
export const money = (amount, currency) =>
  new Intl.NumberFormat('en-AU', {
    style: 'currency',
    currency: currency.toUpperCase(),
    trailingZeroDisplay: 'stripIfInteger',
  }).format(amount / 100);

// "$9.99 a month", "$99 a year", "$25 every 3 months", from GET /billing/price
export function priceText({ amount, currency, interval, intervalCount }) {
  const each = money(amount, currency);
  return intervalCount === 1
    ? `${each} a ${interval}`
    : `${each} every ${intervalCount} ${interval}s`;
}
