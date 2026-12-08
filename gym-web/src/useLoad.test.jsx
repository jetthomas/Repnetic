import { act, renderHook, waitFor } from '@testing-library/react';
import { expect, test } from 'vitest';
import useLoad, { forgetLoads, prefetch } from './useLoad';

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

test('a named load shows its last answer at once next time, then the fresh one', async () => {
  const first = renderHook(() => useLoad(() => Promise.resolve('before'), [], 'routines'));
  await waitFor(() => expect(first.result.current.data).toBe('before'));
  first.unmount(); // e.g. off to another tab, and back
  const fresh = later();
  const { result } = renderHook(() => useLoad(() => fresh.promise, [], 'routines'));
  expect(result.current.data).toBe('before');
  await act(async () => fresh.answer('after'));
  expect(result.current.data).toBe('after');
});

test('an older, slower answer is not kept either', async () => {
  const answers = [later(), later()];
  let calls = 0;
  const { result, unmount } = renderHook(() =>
    useLoad(() => answers[calls++].promise, [], 'routines'),
  );
  act(() => result.current.reload());
  await act(async () => answers[1].answer('new'));
  await act(async () => answers[0].answer('old'));
  unmount();
  expect(renderHook(() => useLoad(() => null, [], 'routines')).result.current.data).toBe('new');
});

test('setData is kept too, and forgetLoads (log out) drops every kept answer', () => {
  const open = () => renderHook(() => useLoad(() => null, [], 'routines'));
  const first = open();
  act(() => first.result.current.setData((list = []) => [...list, 'Push']));
  expect(open().result.current.data).toEqual(['Push']);
  forgetLoads();
  expect(open().result.current.data).toBeUndefined();
});

test('prefetch fills the copy a screen opens with, but never overwrites one', async () => {
  prefetch('routines', () => Promise.resolve(['Push']));
  await act(async () => {});
  prefetch('routines', () => Promise.resolve(['Pull']));
  await act(async () => {});
  expect(renderHook(() => useLoad(() => null, [], 'routines')).result.current.data).toEqual([
    'Push',
  ]);
});

test("a load started before an edit doesn't put back what it changed, but a reload after it does", async () => {
  const answers = [later(), later()];
  let calls = 0;
  const { result } = renderHook(() => useLoad(() => answers[calls++].promise, [], 'edit-race'));
  act(() => result.current.setData(750)); // e.g. a water tap while the screen's load is on its way
  await act(async () => answers[0].answer(500));
  expect(result.current.data).toBe(750);
  expect(renderHook(() => useLoad(() => null, [], 'edit-race')).result.current.data).toBe(750);
  act(() => result.current.reload()); // the save went through
  await act(async () => answers[1].answer('saved'));
  expect(result.current.data).toBe('saved');
});

test("an edit to a day since left changes that day's kept copy, not the day showing", async () => {
  const answers = { a: later(), b: later() };
  const { result, rerender } = renderHook(
    ({ day }) => useLoad(() => answers[day].promise, [day], `left-${day}`),
    { initialProps: { day: 'a' } },
  );
  await act(async () => answers.a.answer(['egg', 'toast']));
  const setA = result.current.setData;
  act(() => setA((list) => list.filter((f) => f !== 'egg'))); // a delete on day a
  rerender({ day: 'b' });
  await act(async () => answers.b.answer(['soup']));
  act(() => setA((list) => ['egg', ...list])); // the delete failed: egg back on day a
  expect(result.current.data).toEqual(['soup']);
  const kept = (name) => renderHook(() => useLoad(() => null, [], name)).result.current.data;
  expect(kept('left-a')).toEqual(['egg', 'toast']);
  expect(kept('left-b')).toEqual(['soup']);
});

test("that edit doesn't hold up the day it belongs to loading again", async () => {
  const [a1, a2, b1] = [later(), later(), later()];
  const loads = { a: [a1, a2], b: [b1] };
  const { result, rerender } = renderHook(
    ({ day }) => useLoad(() => loads[day].shift().promise, [day], `back-${day}`),
    { initialProps: { day: 'a' } },
  );
  await act(async () => a1.answer(['egg']));
  const setA = result.current.setData;
  rerender({ day: 'b' });
  await act(async () => b1.answer(['soup']));
  rerender({ day: 'a' }); // back to day a, loading again
  act(() => setA((list) => list)); // a failed delete's put-back lands meanwhile
  await act(async () => a2.answer(['egg', 'toast']));
  expect(result.current.data).toEqual(['egg', 'toast']);
});

test("a prefetch that answers after log out isn't kept for whoever logs in next", async () => {
  const answer = later();
  prefetch('admin-users', () => answer.promise);
  forgetLoads();
  await act(async () => answer.answer(['the last member’s list']));
  expect(
    renderHook(() => useLoad(() => null, [], 'admin-users')).result.current.data,
  ).toBeUndefined();
});
