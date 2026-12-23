import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { expect, test, vi } from 'vitest';
import { changeEmail } from './api';
import ChangeEmailForm from './ChangeEmailForm';
import { signInWith } from './socialSignIn';

vi.mock('./api', () => ({ changeEmail: vi.fn(() => Promise.resolve()) }));
vi.mock('./socialSignIn', () => ({ providerName: () => 'Google', signInWith: vi.fn() }));

test('a member with no password confirms with Google; closing its sheet sends nothing', async () => {
  const onSent = vi.fn();
  render(<ChangeEmailForm token="t" hasPassword={false} confirmWith="google" onSent={onSent} />);
  fireEvent.change(screen.getByLabelText('New email address'), { target: { value: 'bo@x.com' } });
  const send = () => fireEvent.click(screen.getByRole('button', { name: 'Send link' }));
  signInWith.mockResolvedValueOnce(null); // they closed the sheet
  send();
  await waitFor(() =>
    expect(screen.getByRole('button', { name: 'Send link' }).disabled).toBe(false),
  );
  expect(signInWith).toHaveBeenCalledWith('google');
  expect(changeEmail).not.toHaveBeenCalled();
  expect(onSent).not.toHaveBeenCalled();

  signInWith.mockResolvedValueOnce({ provider: 'google', idToken: 'id', code: 'x' });
  send();
  await waitFor(() => expect(onSent).toHaveBeenCalledWith('bo@x.com'));
  expect(changeEmail).toHaveBeenCalledWith('t', 'bo@x.com', { provider: 'google', idToken: 'id' });
});
