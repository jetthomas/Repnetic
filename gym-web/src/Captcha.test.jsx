import { act, fireEvent, render, screen } from '@testing-library/react';
import { expect, test, vi } from 'vitest';
import { forgotPassword, login, reactivateAccount, register } from './api';

vi.mock('./api', () => ({
  forgotPassword: vi.fn(),
  login: vi.fn(),
  reactivateAccount: vi.fn(),
  register: vi.fn(),
  timeApi: vi.fn(() => Promise.resolve(80)),
}));
vi.mock('./socialSignIn', () => ({ socialProviders: [], providerName: () => '' }));

// Cloudflare's widget, stood in for: each one rendered joins the list. Kept on one object, as
// turnstile.js loads the script once and holds on to the window.turnstile it found then
function captchaWidgets() {
  vi.stubEnv('VITE_TURNSTILE_SITE_KEY', '1x00000000000000000000AA');
  const widgets = [];
  window.turnstile ??= {};
  Object.assign(window.turnstile, { render: (_, opts) => widgets.push(opts), remove: vi.fn() });
  return widgets;
}
const scriptLoaded = () =>
  act(async () =>
    document.querySelector('script[src*="turnstile"]').dispatchEvent(new Event('load')),
  );

test('forgot password waits for the robot check, sends its token, then gets a new one', async () => {
  vi.stubEnv('VITE_TURNSTILE_SITE_KEY', '1x00000000000000000000AA');
  // Imported after the key is set: Captcha.jsx reads it when it loads
  const { default: ForgotPasswordForm } = await import('./ForgotPasswordForm');
  const widgets = [];
  window.turnstile = { render: (_, opts) => widgets.push(opts), remove: vi.fn() };
  const onBack = vi.fn();
  // jsdom 31.3+ answers matchMedia as a light-mode phone, so pick dark here
  localStorage.setItem('theme', 'dark');
  render(<ForgotPasswordForm initialEmail="sam@example.com" onBack={onBack} />);
  // Cloudflare's script arrives
  await act(async () =>
    document.querySelector('script[src*="turnstile"]').dispatchEvent(new Event('load')),
  );
  expect(widgets).toHaveLength(1);
  expect(widgets[0].theme).toBe('dark');
  expect(widgets[0]).toMatchObject({ appearance: 'interaction-only', size: 'flexible' });
  const box = document.querySelector('.captcha');
  expect(box.className, 'no room kept for a hidden box').toBe('captcha');
  act(() => widgets[0]['before-interactive-callback']());
  expect(box.className, 'room above it once it wants a click').toBe('captcha asking');

  const send = () =>
    act(async () => fireEvent.submit(screen.getByRole('button', { name: 'Send reset link' })));
  box.scrollIntoView = vi.fn();
  await send();
  expect(forgotPassword, 'no token yet').not.toHaveBeenCalled();
  expect(screen.getByText("Tick the box below to show you're not a robot.")).toBeTruthy();
  expect(box.scrollIntoView, 'the box, at the end of the form, comes into view').toHaveBeenCalled();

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

test('login waits for the robot check, sends its token, then gets a new one', async () => {
  const widgets = captchaWidgets();
  const { default: LoginForm } = await import('./LoginForm');
  const onLoggedIn = vi.fn();
  render(<LoginForm initialEmail="sam@example.com" onLoggedIn={onLoggedIn} />);
  await scriptLoaded();
  fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'pw' } });
  const logIn = () =>
    act(async () => fireEvent.click(screen.getByRole('button', { name: 'Log in' })));

  await logIn();
  expect(login, 'no token yet').not.toHaveBeenCalled();
  expect(screen.getByText("Checking you're not a robot… try again in a moment.")).toBeTruthy();

  act(() => widgets[0].callback('token-1'));
  login.mockRejectedValueOnce(new Error('Wrong email or password.'));
  await logIn();
  expect(login).toHaveBeenLastCalledWith('sam@example.com', 'pw', true, 'token-1');
  expect(widgets, 'a wrong password needs a new token').toHaveLength(2);

  act(() => widgets[1].callback('token-2'));
  login.mockResolvedValueOnce({ accessToken: 't' });
  await logIn();
  expect(login).toHaveBeenLastCalledWith('sam@example.com', 'pw', true, 'token-2');
  expect(onLoggedIn).toHaveBeenCalled();
});

test('reactivate sends the robot check token', async () => {
  const widgets = captchaWidgets();
  const { default: ReactivateAccountForm } = await import('./ReactivateAccountForm');
  render(<ReactivateAccountForm initialEmail="sam@example.com" onBack={vi.fn()} />);
  await scriptLoaded();
  fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'pw' } });
  act(() => widgets[0].callback('token-1'));
  await act(async () =>
    fireEvent.click(screen.getByRole('button', { name: 'Reactivate account' })),
  );
  expect(reactivateAccount).toHaveBeenCalledWith('sam@example.com', 'pw', 'token-1');
});

test('sign-up waits for the robot check, sends its token, then gets a new one', async () => {
  const widgets = captchaWidgets();
  const { default: CreateAccountForm } = await import('./CreateAccountForm');
  render(<CreateAccountForm initialEmail="sam@example.com" onBack={vi.fn()} />);
  await scriptLoaded();
  fireEvent.change(screen.getByLabelText('First name'), { target: { value: 'Sam' } });
  fireEvent.change(screen.getByLabelText('Last name'), { target: { value: 'Lee' } });
  fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'long enough!' } });
  for (const [box, value] of [
    ['Day', '17'],
    ['Month', '05'],
    ['Year', '1990'],
  ])
    fireEvent.change(screen.getByLabelText(box), { target: { value } });
  const create = () =>
    act(async () => fireEvent.click(screen.getByRole('button', { name: 'Create account' })));

  await create();
  expect(register, 'no token yet').not.toHaveBeenCalled();
  expect(screen.getByText("Checking you're not a robot… try again in a moment.")).toBeTruthy();

  act(() => widgets[0].callback('token-1'));
  await create();
  expect(register).toHaveBeenCalledWith(
    'Sam',
    'Lee',
    'sam@example.com',
    'long enough!',
    '1990-05-17',
    'token-1',
  );
  expect(widgets, 'a token works once').toHaveLength(2);
});

test('a robot check that failed to load can be tried again', async () => {
  vi.resetModules(); // a fresh turnstile.js, with no script loaded yet
  const widgets = captchaWidgets();
  const { default: Captcha } = await import('./Captcha');
  render(<Captcha onToken={vi.fn()} />);
  const lastScript = () => [...document.querySelectorAll('script[src*="turnstile"]')].at(-1);
  const failed = lastScript();
  await act(async () => failed.dispatchEvent(new Event('error')));
  expect(screen.getByRole('alert').textContent).toContain("Couldn't load the robot check.");
  expect(failed.isConnected, 'the failed script goes').toBe(false);

  fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
  expect(lastScript(), 'a new script, not the cached failure').not.toBe(failed);
  await act(async () => lastScript().dispatchEvent(new Event('load')));
  expect(widgets).toHaveLength(1);
  expect(screen.queryByRole('alert')).toBeNull();
});
