import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dayLine, timeText, whenText, withMessage, withPage } from './messages.js';
import { shortDate } from './week.js';

const msgs = (...ids) => ids.map((id) => ({ id }));
const ids = (chat) => chat.messages.map((m) => m.id);

test('a fresh page joins the older ones opened, and replaces its own', () => {
  const old = { messages: msgs(1, 2, 3, 4), more: false };
  const page = { messages: [{ id: 3, readAt: 'now' }, ...msgs(4, 5)], more: true };
  const now = withPage(old, page);
  assert.deepEqual(ids(now), [1, 2, 3, 4, 5]);
  assert.equal(now.messages[2].readAt, 'now');
  assert.equal(now.more, false, 'the oldest ones here are still the first of all');
});

test('one just sent stays when the page was asked for before it', () => {
  const old = { messages: msgs(1, 2), more: false };
  assert.deepEqual(ids(withPage(old, { messages: msgs(1), more: false })), [1, 2]);
  assert.deepEqual(ids(withPage(old, { messages: [], more: false })), [1, 2]);
});

test('after more than a page has come in, it starts again rather than leave a gap', () => {
  const old = { messages: msgs(1, 2), more: false };
  assert.deepEqual(ids(withPage(old, { messages: msgs(60, 61), more: true })), [60, 61]);
  assert.deepEqual(ids(withPage(old, { messages: msgs(3, 4), more: false })), [1, 2, 3, 4]);
});

test('a chat that ended says so even with nothing new in it', () => {
  const old = { messages: msgs(1), more: false, ended: false };
  assert.equal(withPage(old, { messages: msgs(1), more: false, ended: true }).ended, true);
});

test('a sent message goes in once, in order', () => {
  const chat = { messages: msgs(1, 3), more: false };
  assert.deepEqual(ids(withMessage(chat, { id: 2 })), [1, 2, 3]);
  assert.deepEqual(ids(withMessage(chat, { id: 3 })), [1, 3]);
});

test('days read as people say them', () => {
  const now = new Date('2026-12-22T09:00:00');
  assert.equal(dayLine('2026-12-22T00:10:00', now), 'Today');
  assert.equal(dayLine('2026-12-21T23:50:00', now), 'Yesterday');
  assert.match(dayLine('2026-12-20T12:00:00', now), /20/);
});

test('the PT tab says Today and the time only for a message from today, or else its day', (t) => {
  // whenText asks for the time itself, so a run across midnight would fail. Put back after the test
  t.mock.timers.enable({ apis: ['Date'], now: new Date('2026-12-22T09:21:00') });
  const now = new Date();
  assert.equal(whenText(now), `Today ${timeText(now)}`);
  const yesterday = new Date();
  yesterday.setDate(now.getDate() - 1);
  assert.equal(whenText(yesterday), shortDate(yesterday));
  assert.doesNotMatch(whenText(yesterday), /Today/);
});
