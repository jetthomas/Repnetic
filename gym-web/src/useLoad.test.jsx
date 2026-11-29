import { act, renderHook, waitFor } from '@testing-library/react';
import { expect, test } from 'vitest';
import useLoad from './useLoad';

// A promise the test answers when it chooses, to make answers arrive out of order
function later() {
  let answer, fail;
  const promise = new Promise((resolve, reject) => {
    answer = resolve;
    fail = reject;
  });
  return { promise, answer, fail };
}

test('gives the answer, with no error', async () => {
  const { result } = renderHook(() => useLoad(() => Promise.resolve([1, 2]), []));
  expect(result.current.data).toBeUndefined();
  await waitFor(() => expect(result.current.data).toEqual([1, 2]));
  expect(result.current.error).toBe('');
});

test('an older, slower answer never replaces a newer one', async () => {
  const answers = { a: later(), b: later() };
  const { result, rerender } = renderHook(({ key }) => useLoad(() => answers[key].promise, [key]), {
    initialProps: { key: 'a' },
  });
  rerender({ key: 'b' }); // e.g. a new date range picked while the first is still loading
  await act(async () => answers.b.answer('range b'));
  await act(async () => answers.a.answer('range a')); // the first request answers last
  expect(result.current.data).toBe('range b');
});

test('a failed reload shows its error but keeps the last good data', async () => {
  const answers = { a: later(), b: later() };
  const { result, rerender } = renderHook(({ key }) => useLoad(() => answers[key].promise, [key]), {
    initialProps: { key: 'a' },
  });
  await act(async () => answers.a.answer('first'));
  rerender({ key: 'b' });
  await act(async () => answers.b.fail(new Error('No signal')));
  expect(result.current).toMatchObject({ data: 'first', error: 'No signal' });
});

test("a stale request's error is ignored too", async () => {
  const answers = { a: later(), b: later() };
  const { result, rerender } = renderHook(({ key }) => useLoad(() => answers[key].promise, [key]), {
    initialProps: { key: 'a' },
  });
  rerender({ key: 'b' });
  await act(async () => answers.b.answer('fresh'));
  await act(async () => answers.a.fail(new Error('old failure')));
  expect(result.current).toMatchObject({ data: 'fresh', error: '' });
});

test('load() returning null loads nothing, and setData edits in place', async () => {
  let calls = 0;
  const { result } = renderHook(() =>
    useLoad(() => {
      calls += 1;
      return null;
    }, []),
  );
  expect(calls).toBe(1);
  expect(result.current.data).toBeUndefined();
  act(() => result.current.setData(['edited']));
  expect(result.current.data).toEqual(['edited']);
});

test('reload() loads again with the same deps, and the newer answer wins', async () => {
  let calls = 0;
  const { result } = renderHook(() => useLoad(() => Promise.resolve((calls += 1)), []));
  await waitFor(() => expect(result.current.data).toBe(1));
  act(() => result.current.reload()); // e.g. after a routine is deleted
  await waitFor(() => expect(result.current.data).toBe(2));
  act(() => result.current.reload());
  await waitFor(() => expect(result.current.data).toBe(3));
});

test('reload and setData stay the same functions, so effects can depend on them', async () => {
  const { result, rerender } = renderHook(() => useLoad(() => Promise.resolve(1), []));
  const { reload, setData } = result.current;
  await waitFor(() => expect(result.current.data).toBe(1));
  rerender();
  expect(result.current.reload).toBe(reload);
  expect(result.current.setData).toBe(setData);
});
