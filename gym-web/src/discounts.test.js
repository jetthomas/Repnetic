import { test } from 'node:test';
import assert from 'node:assert/strict';
import { codeState, endOfDay, savingLine, usesLine, whatItGives } from './discounts.js';

const NOW = Date.UTC(2026, 11, 15);
const secs = (ms) => ms / 1000;
const code = (over) => ({
  code: 'SUMMER20',
  active: true,
  percentOff: 20,
  duration: 'repeating',
  months: 3,
  uses: 4,
  maxUses: null,
  expiresAt: null,
  ...over,
});

test('a code says why members can no longer use it', () => {
  assert.equal(codeState(code(), NOW), 'Active');
  assert.equal(codeState(code({ active: false }), NOW), 'Off');
  assert.equal(codeState(code({ maxUses: 4 }), NOW), 'Used up', 'still active in Stripe');
  assert.equal(codeState(code({ expiresAt: secs(NOW) }), NOW), 'Ended');
  assert.equal(codeState(code({ expiresAt: secs(NOW) + 60 }), NOW), 'Active');
});

test('what each kind of code gives', () => {
  assert.equal(whatItGives(code()), '20% off for 3 months');
  assert.equal(whatItGives(code({ months: 1 })), '20% off for 1 month');
  assert.equal(whatItGives(code({ duration: 'once' })), '20% off the first payment');
  assert.equal(whatItGives(code({ duration: 'forever' })), '20% off every payment');
  assert.equal(whatItGives(code({ percentOff: 100, duration: 'once' })), 'First payment free');
  assert.equal(whatItGives(code({ percentOff: 100 })), 'Free for 3 months');
  assert.equal(whatItGives(code({ percentOff: null })), 'Set up in Stripe');
});

test('uses, and the last day once there is one', () => {
  assert.equal(usesLine(code(), NOW), '4 used');
  assert.equal(usesLine(code({ maxUses: 50 }), NOW), '4 used of 50');
  const later = secs(NOW) + 86_400;
  assert.match(usesLine(code({ maxUses: 50, expiresAt: later }), NOW), /^4 used of 50, until \S/);
  assert.match(usesLine(code({ expiresAt: secs(NOW) - 1 }), NOW), /^4 used, ended \S/);
});

test('what a member would pay', () => {
  const price = { amount: 999, currency: 'aud', interval: 'month', intervalCount: 1 };
  // "A$9.99" unless the computer is set to Australia
  const line = (...args) => savingLine(price, ...args).replaceAll('A$', '$');
  assert.equal(
    line(20, 'repeating', 3),
    'Members pay $7.99 instead of $9.99 a month for 3 months, then $9.99.',
  );
  assert.equal(
    line(100, 'once'),
    'Members pay $0 instead of $9.99 for their first payment, then $9.99 a month.',
  );
  assert.equal(
    line(15, 'forever'),
    'Members pay $8.49 instead of $9.99 a month, for as long as they stay.',
    '849.15 cents rounds to 849',
  );
});

test('a last day lasts until its end on this device', () => {
  const end = new Date(endOfDay('2027-01-31') * 1000);
  assert.deepEqual(
    [end.getFullYear(), end.getMonth(), end.getDate(), end.getHours(), end.getMinutes()],
    [2027, 0, 31, 23, 59],
  );
});
