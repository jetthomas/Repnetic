import { act, fireEvent, render, screen } from '@testing-library/react';
import { expect, onTestFinished, test, vi } from 'vitest';
import { register, socialLogin, serverReady } from './api';
import CreateAccountForm from './CreateAccountForm';

vi.mock('./api', () => ({
  register: vi.fn(() => Promise.resolve()),
  socialLogin: vi.fn(),
  serverReady: vi.fn(() => Promise.resolve(80)),
}));
vi.mock('./socialSignIn', () => ({
  socialProviders: ['google'],
  providerName: () => 'Google',
  signInWith: vi.fn(() => Promise.resolve({ provider: 'google', idToken: 'google-id-token' })),
}));

test('after signing up: which inbox to look in, a way to fix the address, and on to log in', async () => {
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
  const onBack = vi.fn();
  render(<CreateAccountForm onBack={onBack} />);
  const type = (name, value) =>
    fireEvent.change(screen.getByLabelText(name), { target: { value } });
  type('First name', 'Ana');
  type('Last name', 'Lima');
  type('Day', '17');
  type('Month', '5');
  type('Year', '1990');
  type('Email address', 'ana@x.con');
  type('Password', 'long enough 1!');
  const submit = () =>
    act(async () => fireEvent.click(screen.getByRole('button', { name: 'Create account' })));
  await submit();
  // The box for marketing emails starts empty: nobody gets them without ticking it
  expect(register.mock.lastCall[5]).toBe(false);
  const title = screen.getByRole('heading', { name: 'Check your email' });
  expect(document.activeElement).toBe(title);
  expect(screen.getByText('ana@x.con')).toBeTruthy();
  // Everything typed is still there
  fireEvent.click(screen.getByRole('button', { name: 'Wrong address? Change it' }));
  expect(screen.getByLabelText('First name').value).toBe('Ana');
  type('Email address', 'ana@x.com');
  fireEvent.click(screen.getByLabelText('Email me new features, tips and offers (optional)'));
  await submit();
  expect(register.mock.lastCall[5]).toBe(true);
  fireEvent.click(screen.getByRole('button', { name: 'Go to log in' }));
  expect(onBack).toHaveBeenCalledWith('ana@x.com', expect.stringMatching(/Open the link/));
});

const failed = (status) => Object.assign(new Error('no'), { status });
const google = () => screen.getByRole('button', { name: 'Continue with Google' });

test('Google signs a new member straight in', async () => {
  socialLogin.mockResolvedValueOnce({ accessToken: 'the-token' });
  const onLoggedIn = vi.fn();
  render(<CreateAccountForm onLoggedIn={onLoggedIn} />);
  await act(async () => fireEvent.click(google()));
  expect(socialLogin).toHaveBeenCalledWith(
    expect.objectContaining({ idToken: 'google-id-token', remember: true }),
  );
  expect(onLoggedIn).toHaveBeenCalledWith({ accessToken: 'the-token', remember: true });
});

test('Google on an account that needs more goes to Log in, which asks for it', async () => {
  const onBack = vi.fn();
  const onLoggedIn = vi.fn();
  render(<CreateAccountForm onBack={onBack} onLoggedIn={onLoggedIn} />);
  socialLogin
    .mockResolvedValueOnce({ challenge: 'c1' })
    .mockRejectedValueOnce(failed(403))
    .mockRejectedValueOnce(failed(409));
  for (const says of [/enter your code/, /deactivated/, /with a password/]) {
    await act(async () => fireEvent.click(google()));
    expect(onBack).toHaveBeenLastCalledWith('', expect.stringMatching(says));
  }
  expect(onLoggedIn).not.toHaveBeenCalled();
});

test('with the server down it says so and waits; Check again brings the form back', async () => {
  serverReady.mockRejectedValueOnce(failed(530));
  await act(async () => render(<CreateAccountForm />));
  expect(screen.getByText('Our server is down right now')).toBeTruthy();
  const create = screen.getByRole('button', { name: 'Create account' });
  expect([create.disabled, google().disabled]).toEqual([true, true]);
  await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Check again' })));
  expect(screen.queryByText('Our server is down right now')).toBeNull();
  expect(create.disabled).toBe(false);
});

test('with the server down it counts down and checks by itself', async () => {
  vi.useFakeTimers();
  onTestFinished(() => vi.useRealTimers());
  serverReady.mockRejectedValueOnce(failed(530));
  await act(async () => render(<CreateAccountForm />));
  await act(async () => vi.advanceTimersByTime(10_000));
  screen.getByText('Trying again in 20 s');
  await act(async () => vi.advanceTimersByTime(20_000));
  expect(screen.queryByText('Our server is down right now')).toBeNull();
});

test("no signal isn't the server being down", async () => {
  serverReady.mockRejectedValueOnce(new Error("Couldn't connect."));
  await act(async () => render(<CreateAccountForm />));
  expect(screen.queryByText('Our server is down right now')).toBeNull();
});
