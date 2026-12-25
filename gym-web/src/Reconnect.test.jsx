import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import Reconnect from './Reconnect';
import useLoad from './useLoad';

const load = vi.fn();
function Page() {
  const { data } = useLoad(load, []);
  return <p>{data}</p>;
}
const show = () =>
  render(
    <>
      <Page />
      <Reconnect />
    </>,
  );
const answers = (status) => Object.assign(new Error('no'), { status });

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

test('with no answer it counts down, tries by itself, and goes once the page has loaded', async () => {
  load.mockRejectedValueOnce(answers()).mockRejectedValueOnce(answers(530));
  load.mockResolvedValue('Loaded');
  await act(async () => show());
  expect(screen.getByRole('timer').textContent).toBe('Trying again in 30 s');
  await act(async () => vi.advanceTimersByTime(12_000));
  expect(screen.getByRole('timer').textContent).toBe('Trying again in 18 s');
  await act(async () => vi.advanceTimersByTime(18_000));
  expect(load).toHaveBeenCalledTimes(2);
  expect(screen.getByRole('timer').textContent, 'still down').toBe('Trying again in 30 s');
  await act(async () => window.dispatchEvent(new Event('online')));
  expect(screen.getByText('Loaded')).toBeTruthy();
  expect(screen.queryByText('Can’t connect')).toBeNull();
});

test('Try now loads it at once, and leaving the page stops the tries', async () => {
  load.mockRejectedValue(answers());
  const { unmount } = await act(async () => show());
  await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Try now' })));
  expect(load).toHaveBeenCalledTimes(2);
  unmount();
  await act(async () => render(<Reconnect />));
  expect(screen.queryByText('Can’t connect')).toBeNull();
});

test('an answer that is an error is not a lost connection', async () => {
  for (const status of [403, 404, 500]) {
    load.mockRejectedValueOnce(answers(status));
    const { unmount } = await act(async () => show());
    expect(screen.queryByText('Can’t connect'), String(status)).toBeNull();
    unmount();
  }
});
