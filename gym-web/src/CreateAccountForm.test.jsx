import { act, fireEvent, render, screen } from '@testing-library/react';
import { expect, test, vi } from 'vitest';
import CreateAccountForm from './CreateAccountForm';

vi.mock('./api', () => ({ register: vi.fn(() => Promise.resolve()) }));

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
  const title = screen.getByRole('heading', { name: 'Check your email' });
  expect(document.activeElement).toBe(title);
  expect(screen.getByText('ana@x.con')).toBeTruthy();
  // Everything typed is still there
  fireEvent.click(screen.getByRole('button', { name: 'Wrong address? Change it' }));
  expect(screen.getByLabelText('First name').value).toBe('Ana');
  type('Email address', 'ana@x.com');
  await submit();
  fireEvent.click(screen.getByRole('button', { name: 'Go to log in' }));
  expect(onBack).toHaveBeenCalledWith('ana@x.com', expect.stringMatching(/Open the link/));
});
