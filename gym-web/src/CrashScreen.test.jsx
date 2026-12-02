import { render, screen } from '@testing-library/react';
import { expect, test, vi } from 'vitest';
import { reportError } from './api';
import CrashScreen from './CrashScreen';

vi.mock('./api', () => ({ reportError: vi.fn() }));

function Broken() {
  throw new Error('boom');
}

test('a screen that throws shows the crash screen instead of a blank page', () => {
  // React logs the caught error; keep the test output clean
  vi.spyOn(console, 'error').mockImplementation(() => {});
  render(
    <CrashScreen>
      <Broken />
    </CrashScreen>,
  );
  expect(screen.getByRole('alert').textContent).toContain('Something went wrong.');
  expect(screen.getByRole('button', { name: 'Reload' })).toBeTruthy();
  expect(reportError).toHaveBeenCalledWith('crash', expect.objectContaining({ message: 'boom' }));
});

test('with no error it shows the app', () => {
  render(<CrashScreen>fine</CrashScreen>);
  expect(screen.getByText('fine')).toBeTruthy();
  expect(reportError).not.toHaveBeenCalled();
});
