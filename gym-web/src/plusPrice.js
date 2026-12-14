// "$9.99 a month", "$99 a year", "$25 every 3 months", from GET /billing/price.
// shortcut: amount / 100 assumes a currency with cents (AUD, USD); fine unless Plus is sold in yen
export function priceText({ amount, currency, interval, intervalCount }) {
  const money = new Intl.NumberFormat('en-AU', {
    style: 'currency',
    currency: currency.toUpperCase(),
    trailingZeroDisplay: 'stripIfInteger',
  }).format(amount / 100);
  return intervalCount === 1
    ? `${money} a ${interval}`
    : `${money} every ${intervalCount} ${interval}s`;
}
