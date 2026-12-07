import { act, fireEvent, render, screen } from '@testing-library/react';
import { expect, test, vi } from 'vitest';
import { forgotPassword } from './api';

vi.mock('./api', () => ({ forgotPassword: vi.fn() }));

test('forgot password waits for the robot check, sends its token, then gets a new one', async () => {
  vi.stubEnv('VITE_TURNSTILE_SITE_KEY', '1x00000000000000000000AA');
  // Imported after the key is set: Captcha.jsx reads it when it loads
  const { default: ForgotPasswordForm } = await import('./ForgotPasswordForm');
  const widgets = [];
  window.turnstile = { render: (_, opts) => widgets.push(opts), remove: vi.fn() };
  const onBack = vi.fn();
  render(<ForgotPasswordForm initialEmail="sam@example.com" onBack={onBack} />);
  // Cloudflare's script arrives
  await act(async () =>
    document.querySelector('script[src*="turnstile"]').dispatchEvent(new Event('load')),
  );
  expect(widgets).toHaveLength(1);
  expect(widgets[0].theme).toBe('dark');

  const send = () =>
    act(async () => fireEvent.submit(screen.getByRole('button', { name: 'Send reset link' })));
  await send();
  expect(forgotPassword, 'no token yet').not.toHaveBeenCalled();
  expect(screen.getByText("Wait for the robot check's tick, then try again.")).toBeTruthy();

  act(() => widgets[0].callback('token-1'));
  forgotPassword.mockRejectedValueOnce(new Error('Too many tries. Wait a moment.'));
  await send();
  expect(forgotPassword).toHaveBeenLastCalledWith('sam@example.com', 'token-1');
  await act(() => Promise.resolve());
  expect(window.turnstile.remove, 'the spent widget goes').toHaveBeenCalledWith(1);
  expect(widgets, 'a new one takes its place').toHaveLength(2);

  act(() => widgets[1].callback('token-2'));
  forgotPassword.mockResolvedValueOnce();
  await send();
  expect(forgotPassword).toHaveBeenLastCalledWith('sam@example.com', 'token-2');
  expect(onBack).toHaveBeenCalled();
});
