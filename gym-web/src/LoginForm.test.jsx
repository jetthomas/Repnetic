import { act, fireEvent, render, screen } from '@testing-library/react';
import { expect, test, vi } from 'vitest';
import { socialLogin, verify2fa } from './api';
import LoginForm from './LoginForm';
import { signInWith } from './socialSignIn';

vi.mock('./api', () => ({
  login: vi.fn(),
  serverReady: vi.fn(() => Promise.resolve(80)),
  socialLogin: vi.fn(() => Promise.resolve({ challenge: 'the-challenge' })),
  verify2fa: vi.fn(() => Promise.resolve({ accessToken: 'the-token', twoFactor: true })),
}));
vi.mock('./socialSignIn', () => ({
  socialProviders: ['google'],
  providerName: () => 'Google',
  signInWith: vi.fn(() => Promise.resolve({ provider: 'google', idToken: 'google-id-token' })),
}));

test('Google on a 2FA account asks for the code, then signs in with it', async () => {
  const onLoggedIn = vi.fn();
  render(<LoginForm onLoggedIn={onLoggedIn} />);
  await act(async () => fireEvent.click(screen.getByText('Continue with Google')));
  expect(socialLogin).toHaveBeenCalledWith(
    expect.objectContaining({ provider: 'google', idToken: 'google-id-token' }),
  );
  expect(screen.getByRole('heading', { name: 'Enter your code' })).toBeTruthy();

  fireEvent.change(screen.getByLabelText('6-digit code from your authenticator app'), {
    target: { value: '123456' },
  });
  await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Enter code' })));
  expect(verify2fa).toHaveBeenCalledWith('the-challenge', '123456', true);
  expect(onLoggedIn).toHaveBeenCalledWith(expect.objectContaining({ accessToken: 'the-token' }));
});

const refused = (status, message) => Object.assign(new Error(message), { status });

test('Google on an email that has a password links once that password is given', async () => {
  socialLogin
    .mockRejectedValueOnce(refused(409, 'This email already has a Repnetic password.'))
    .mockRejectedValueOnce(refused(401, 'Wrong email or password.'))
    .mockResolvedValueOnce({ accessToken: 'the-token' });
  const onLoggedIn = vi.fn();
  render(<LoginForm onLoggedIn={onLoggedIn} />);
  await act(async () => fireEvent.click(screen.getByText('Continue with Google')));
  expect(screen.getByText('This email already has a Repnetic password.')).toBeTruthy();
  const add = () => screen.getByRole('button', { name: 'Add Google and log in' });
  expect(add().disabled).toBe(true); // nothing typed yet

  const type = (value) =>
    fireEvent.change(screen.getByLabelText('Password'), { target: { value } });
  type('wrong-Password-1!');
  await act(async () => fireEvent.click(add()));
  // A wrong one can be tried again, with the same sign-in
  expect(screen.getByText('Wrong email or password.')).toBeTruthy();
  type('right-Password-1!');
  await act(async () => fireEvent.click(add()));

  expect(signInWith).toHaveBeenCalledTimes(1); // Google's sheet only once
  expect(socialLogin).toHaveBeenLastCalledWith(
    expect.objectContaining({ idToken: 'google-id-token', password: 'right-Password-1!' }),
  );
  expect(onLoggedIn).toHaveBeenCalledWith(expect.objectContaining({ accessToken: 'the-token' }));
});

test('a plain Google sign-in sends no password', async () => {
  socialLogin.mockResolvedValueOnce({ accessToken: 'the-token' });
  render(<LoginForm onLoggedIn={vi.fn()} />);
  fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'typed-but-unused' } });
  await act(async () => fireEvent.click(screen.getByText('Continue with Google')));
  expect(socialLogin.mock.calls[0][0]).not.toHaveProperty('password');
});

test('the whole page is one main landmark, so screen readers can jump to it', async () => {
  const { container } = render(<LoginForm onLoggedIn={vi.fn()} />);
  expect(screen.getByRole('main')).toBe(container.firstChild);
  await act(async () => fireEvent.click(screen.getByText('Continue with Google')));
  expect(screen.getByRole('heading', { name: 'Enter your code' })).toBeTruthy();
  expect(screen.getByRole('main')).toBe(container.firstChild);
});

test('Log in shows the logo and name above its title', () => {
  render(<LoginForm onLoggedIn={vi.fn()} />);
  const card = document.querySelector('.login-card');
  expect(card.firstElementChild.textContent).toBe('Repnetic');
  expect(card.children[1].textContent).toMatch(/^Log your workouts/);
  expect(card.querySelector('h1').textContent).toBe('Log in');
});
