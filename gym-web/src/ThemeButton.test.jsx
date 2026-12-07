import { act, fireEvent, render, screen } from '@testing-library/react';
import { expect, test, vi } from 'vitest';

test('light or dark follows the phone until the member picks one, then keeps their pick', async () => {
  let phoneChanged;
  const phone = { matches: true, addEventListener: (_, f) => (phoneChanged = f) };
  vi.stubGlobal('matchMedia', () => phone);
  // Imported after the stub: theme.js reads the phone's setting when it loads
  const { default: ThemeButton } = await import('./ThemeButton');
  render(<ThemeButton />);
  const button = screen.getByRole('button', { name: 'Dark mode' });
  const theme = () => document.documentElement.dataset.theme;
  expect(theme()).toBe('light');
  expect(button.getAttribute('aria-pressed')).toBe('false');

  phone.matches = false;
  act(() => phoneChanged());
  expect(theme(), 'the phone switched to dark').toBe('dark');
  expect(button.getAttribute('aria-pressed')).toBe('true');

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
  document.startViewTransition = (update) => (update(), { ready: Promise.resolve() });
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

  reduced = true;
  animate.mockClear();
  const before = document.documentElement.dataset.theme;
  await tap();
  expect(animate).not.toHaveBeenCalled();
  expect(document.documentElement.dataset.theme, 'still switches').not.toBe(before);
  delete document.startViewTransition;
  delete document.documentElement.animate;
});
