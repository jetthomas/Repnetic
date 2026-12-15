import { fireEvent, render, screen } from '@testing-library/react';
import { expect, test } from 'vitest';
import NavBar from './NavBar';

test('Skip to content comes first and moves focus past the bar to the page', () => {
  render(
    <>
      <NavBar token="t" page="home" onNavigate={() => {}} />
      <main>
        <h1>Dashboard</h1>
      </main>
    </>,
  );
  const skip = screen.getByRole('link', { name: 'Skip to content' });
  expect(skip.closest('header').querySelector('a, button')).toBe(skip);
  fireEvent.click(skip);
  expect(document.activeElement).toBe(screen.getByRole('main'));
});
