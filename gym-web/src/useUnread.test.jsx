import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { getUnread, waitForNews } from './api';
import { NEWS } from './messages';
import useUnread from './useUnread';

vi.mock('./api', () => ({ getUnread: vi.fn(), waitForNews: vi.fn() }));

const token = `x.${btoa(JSON.stringify({ sub: 7 }))}.y`;
const chat = (count) => [{ id: 1, coach: true, count }];
let answer; // the wait the API is holding: { resolve, reject }
const looked = vi.fn();

beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  waitForNews.mockImplementation(
    () => new Promise((resolve, reject) => (answer = { resolve, reject })),
  );
  getUnread.mockResolvedValue(chat(1));
  window.addEventListener(NEWS, looked);
});
afterEach(() => {
  window.removeEventListener(NEWS, looked);
  vi.useRealTimers();
});
const run = (fn = () => {}) =>
  act(async () => {
    fn();
    await vi.advanceTimersByTimeAsync(1000);
  });

test('each answer counts again, tells the open chat, and asks on from where it was', async () => {
  const { result, unmount } = renderHook(() => useUnread(token, true));
  await run(() => answer.resolve({ seen: 40 }));
  expect(result.current[0]).toEqual(chat(1));
  expect(waitForNews.mock.calls.map((c) => c[1])).toEqual([0, 40]);
  await run();
  expect(getUnread, 'nothing asked while nothing happens').toHaveBeenCalledTimes(1);
  getUnread.mockResolvedValue(chat(2));
  await run(() => answer.resolve({ seen: 41 }));
  expect(result.current[0]).toEqual(chat(2));
  expect(looked).toHaveBeenCalledTimes(2);
  unmount();
  await run(() => answer.resolve({ seen: 42 }));
  expect(waitForNews).toHaveBeenCalledTimes(3);
  expect(getUnread).toHaveBeenCalledTimes(2);
});

test('without the wait (no signal, an older API) it still counts, 10 seconds apart', async () => {
  const { result } = renderHook(() => useUnread(token, true));
  await run(() => answer.reject(new Error('Not found')));
  expect(result.current[0]).toEqual(chat(1));
  expect(waitForNews).toHaveBeenCalledTimes(1);
  await act(async () => vi.advanceTimersByTimeAsync(10_000));
  expect(waitForNews).toHaveBeenCalledTimes(2);
});

test('put away it stops; back on screen it asks at once, and only once', async () => {
  const shown = vi.spyOn(document, 'visibilityState', 'get');
  renderHook(() => useUnread(token, true));
  const old = answer;
  shown.mockReturnValue('hidden');
  await run(() => old.resolve({ seen: 40 }));
  expect(getUnread).not.toHaveBeenCalled();
  shown.mockRestore();
  await run(() => document.dispatchEvent(new Event('visibilitychange')));
  expect(waitForNews).toHaveBeenCalledTimes(2);
  // Tabs switched back and forth don't leave a pile of waits behind
  await run(() => document.dispatchEvent(new Event('visibilitychange')));
  expect(waitForNews.mock.calls.map((c) => c[2].aborted)).toEqual([true, true, false]);
});

test('a member with no PT and no clients asks nothing', async () => {
  renderHook(() => useUnread(token, false));
  await run();
  expect(waitForNews).not.toHaveBeenCalled();
});
