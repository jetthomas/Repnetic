import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { expect, test, vi } from 'vitest';
import { endClient, getClients, inviteClient } from './api';
import ClientsScreen from './ClientsScreen';

vi.mock('./api', () => ({
  getClients: vi.fn(() =>
    Promise.resolve([
      {
        id: 9,
        email: 'sam@x.com',
        name: 'Sam Lee',
        status: 'active',
        since: '2026-12-01T00:00:00Z',
      },
      { id: 10, email: 'kim@x.com', name: null, status: 'invited', since: '2026-12-08T00:00:00Z' },
    ]),
  ),
  inviteClient: vi.fn(() => Promise.resolve()),
  endClient: vi.fn(() => Promise.resolve()),
}));

const row = (text) => screen.getByText(text).closest('li');

test('an active client shows their name and End; a waiting invite only its email and Cancel', async () => {
  render(<ClientsScreen token="t" />);
  await screen.findByText('Sam Lee');
  expect(within(row('Sam Lee')).getByText(/sam@x\.com, since/)).toBeTruthy();
  expect(within(row('Sam Lee')).getByRole('button', { name: 'End' })).toBeTruthy();
  expect(within(row('kim@x.com')).getByText(/^Invite sent/)).toBeTruthy();
  expect(within(row('kim@x.com')).getByRole('button', { name: 'Cancel' })).toBeTruthy();
});

test('inviting says it was sent, the same for anyone, and loads the list again', async () => {
  render(<ClientsScreen token="t" />);
  await screen.findByText('Sam Lee');
  fireEvent.change(screen.getByLabelText('Client’s email'), { target: { value: 'new@x.com' } });
  // Leaving the box ends "still typing", as a pause would, so a blank box would now show its error
  fireEvent.blur(screen.getByLabelText('Client’s email'));
  await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Invite' })));
  expect(inviteClient).toHaveBeenCalledWith('t', 'new@x.com');
  expect(screen.getByRole('status').textContent).toMatch(/^Invite sent to new@x\.com\./);
  expect(screen.getByLabelText('Client’s email').value).toBe('');
  expect(
    screen.queryByText('Enter your email address.'),
    'the emptied box is a fresh one',
  ).toBeNull();
  expect(getClients).toHaveBeenCalledTimes(2);
});

test("End asks first, and only the dialog's End ends it", async () => {
  render(<ClientsScreen token="t" />);
  await screen.findByText('Sam Lee');
  fireEvent.click(within(row('Sam Lee')).getByRole('button', { name: 'End' }));
  const dialog = screen.getByRole('dialog');
  expect(within(dialog).getByText('Stop coaching Sam Lee?')).toBeTruthy();
  expect(endClient).not.toHaveBeenCalled();
  await act(async () => fireEvent.click(within(dialog).getByRole('button', { name: 'End' })));
  expect(endClient).toHaveBeenCalledWith('t', 9);
  expect(screen.queryByRole('dialog')).toBeNull();
});

test('a failed End closes the dialog and shows why on the page', async () => {
  endClient.mockRejectedValueOnce(new Error('No signal.'));
  render(<ClientsScreen token="t" />);
  await screen.findByText('Sam Lee');
  fireEvent.click(within(row('Sam Lee')).getByRole('button', { name: 'End' }));
  await act(async () =>
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'End' })),
  );
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(await screen.findByText('No signal.')).toBeTruthy();
});
