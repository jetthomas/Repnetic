import { act, fireEvent, render, screen } from '@testing-library/react';
import { expect, test, vi } from 'vitest';

test('light or dark follows the phone until the member picks one, then keeps their pick', async () => {
  let phoneChanged;
  const phone = { matches: true, addEventListener: (_, f) => (phoneChanged = f) };
  vi.stubGlobal('matchMedia', () => phone);
  localStorage.removeItem('theme');
  // Imported afresh, after the stub: theme.js reads the phone's setting when it loads
  vi.resetModules();
  const { default: ThemeButton } = await import('./ThemeButton');
  render(<ThemeButton />);
  const button = screen.getByRole('button', { name: 'Dark mode' });
  const theme = () => document.documentElement.dataset.theme;
  expect(theme()).toBe('light');
  expect(button.getAttribute('aria-pressed')).toBe('false');
  const swap = button.querySelector('.icon-swap');
  expect(swap.querySelectorAll('svg')).toHaveLength(2); // sun and moon, one hidden, to crossfade
  expect(swap.dataset.on).toBe('false');

  phone.matches = false;
  act(() => phoneChanged());
  expect(theme(), 'the phone switched to dark').toBe('dark');
  expect(button.getAttribute('aria-pressed')).toBe('true');
  expect(swap.dataset.on).toBe('true');

  fireEvent.click(button);
  expect(theme()).toBe('light');
  expect(localStorage.getItem('theme')).toBe('light');
  act(() => phoneChanged());
  expect(theme(), 'the pick beats the phone').toBe('light');
});

test('a tap opens the new theme out from a line down the middle, unless motion is reduced', async () => {
  const { default: ThemeButton } = await import('./ThemeButton');
  let reduced = false;
  vi.stubGlobal('matchMedia', (q) => ({ matches: reduced && q.includes('reduce') }));
  const solid = () => document.documentElement.classList.contains('theme-wipe');
  let solidAtSnapshot;
  const ends = [];
  document.startViewTransition = (update) => {
    solidAtSnapshot = solid();
    update();
    return { ready: Promise.resolve(), finished: new Promise((end) => ends.push(end)) };
  };
  const animate = vi.fn();
  document.documentElement.animate = animate;
  render(<ThemeButton />);
  const tap = () =>
    act(async () => fireEvent.click(screen.getByRole('button', { name: 'Dark mode' })));

  await tap();
  expect(animate).toHaveBeenCalledWith(
    { clipPath: ['inset(0 50% 0 50%)', 'inset(0 0 0 0)'] },
    expect.objectContaining({ duration: 700, pseudoElement: '::view-transition-new(root)' }),
  );
  expect(solidAtSnapshot, 'the bars are solid when the old page is snapshotted').toBe(true);

  const mid = document.documentElement.dataset.theme;
  await tap();
  expect(document.documentElement.dataset.theme, 'a tap mid-wipe is ignored').toBe(mid);
  expect(ends, 'and starts no second wipe').toHaveLength(1);
  await act(async () => ends[0]());
  expect(solid(), 'see-through again once the wipe is done').toBe(false);
  await tap();
  expect(document.documentElement.dataset.theme, 'the next tap after it switches').not.toBe(mid);
  await act(async () => ends[1]());

  reduced = true;
  animate.mockClear();
  const before = document.documentElement.dataset.theme;
  await tap();
  expect(animate).not.toHaveBeenCalled();
  expect(document.documentElement.dataset.theme, 'still switches').not.toBe(before);
  delete document.startViewTransition;
  delete document.documentElement.animate;
});
