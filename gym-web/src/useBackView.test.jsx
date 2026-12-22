import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { expect, test } from 'vitest';
import useBackView from './useBackView';

// A list with rows that open, like the dashboard's workouts
function List({ valid }) {
  const [view, open, close] = useBackView('test', 'list', valid);
  return (
    <>
      <p>{view}</p>
      <button onClick={() => open('a')}>Open a</button>
      <button onClick={() => open('b')}>Open b</button>
      <button onClick={() => open('b', { replace: true })}>Swap to b</button>
      <button onClick={close}>Close</button>
    </>
  );
}

const shows = (text) => waitFor(() => expect(screen.getByRole('paragraph').textContent).toBe(text));
const back = () => act(() => window.history.back());

test('Back from an opened view returns to the list, and a reload reopens the view', async () => {
  const { unmount } = render(<List />);
  fireEvent.click(screen.getByText('Open a'));
  await shows('a');
  // A reload draws the screen again from what history holds
  unmount();
  render(<List />);
  await shows('a');
  back();
  await shows('list');
});

test("the view's own Close steps back, so no extra step is left for Back", async () => {
  render(<List />);
  fireEvent.click(screen.getByText('Open a'));
  const entries = window.history.length;
  fireEvent.click(screen.getByText('Close'));
  await shows('list');
  await waitFor(() => expect(window.history.state?.views?.test).toBeUndefined());
  // Stepped back to the list's own step: no new one, and Forward is the way to the view
  expect(window.history.length).toBe(entries);
  act(() => window.history.forward());
  await shows('a');
});

test('a view opened in place of another: Close goes past it to the list', async () => {
  render(<List />);
  fireEvent.click(screen.getByText('Open a'));
  fireEvent.click(screen.getByText('Swap to b'));
  await shows('b');
  fireEvent.click(screen.getByText('Close'));
  await shows('list');
  await waitFor(() => expect(window.history.state?.views?.test).toBeUndefined());
});

test("a view history can't open any more (a finished workout) shows the list", async () => {
  render(<List />);
  fireEvent.click(screen.getByText('Open a'));
  fireEvent.click(screen.getByText('Open b'));
  back();
  await shows('a');
  const { unmount } = render(<List valid={(v) => v !== 'a'} />);
  unmount();
  // The second list reads history as a reload would
  render(<List valid={(v) => v !== 'a'} />);
  expect(screen.getAllByRole('paragraph').at(-1).textContent).toBe('list');
});

test("closed and another opened at once: the new one is recorded after the first's Back lands", async () => {
  render(<List />);
  fireEvent.click(screen.getByText('Open a'));
  act(() => {
    fireEvent.click(screen.getByText('Close'));
    fireEvent.click(screen.getByText('Open b'));
  });
  await shows('b');
  await waitFor(() => expect(window.history.state?.views?.test).toBe('b'));
  back();
  await shows('list');
});
