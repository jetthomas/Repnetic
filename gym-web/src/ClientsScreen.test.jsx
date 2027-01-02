import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { expect, test, vi } from 'vitest';
import { endClient, getClients, getMessages, inviteClient } from './api';
import ClientsScreen from './ClientsScreen';

// As the API signs them: the app reads whose it is
const token = `x.${btoa(JSON.stringify({ sub: 7 }))}.y`;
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
  getMessages: vi.fn(() => Promise.resolve({ messages: [], more: false, ended: false })),
}));

const row = (text) => screen.getByText(text).closest('li');
// End coaching is in the client's ⋯
const pressEnd = () => {
  fireEvent.click(within(row('Sam Lee')).getByRole('button', { name: 'More for Sam Lee' }));
  fireEvent.click(screen.getByRole('button', { name: 'End coaching' }));
};

test('an active client shows their name and Open, with their email and End in the menu; a waiting invite only its email and Cancel', async () => {
  render(<ClientsScreen token={token} />);
  await screen.findByText('Sam Lee');
  expect(within(row('Sam Lee')).getByRole('button', { name: 'Open Sam Lee' })).toBeTruthy();
  expect(screen.queryByText('sam@x.com')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'More for Sam Lee' }));
  const menu = within(screen.getByRole('dialog', { name: 'Sam Lee' }));
  expect(menu.getByText('sam@x.com')).toBeTruthy();
  expect(menu.getByRole('button', { name: 'End coaching' })).toBeTruthy();
  fireEvent.click(menu.getByRole('button', { name: 'Done' }));
  expect(within(row('kim@x.com')).queryByRole('button', { name: /Open/ })).toBeNull();
  expect(within(row('kim@x.com')).getByText(/^Invite sent/)).toBeTruthy();
  expect(within(row('kim@x.com')).getByRole('button', { name: 'Cancel' })).toBeTruthy();
});

test("a client's row counts their new messages, and its button opens the chat", async () => {
  render(
    <ClientsScreen token={token} unread={[{ id: 9, coach: true, count: 2 }]} onRead={vi.fn()} />,
  );
  await screen.findByText('Sam Lee');
  expect(within(row('kim@x.com')).queryByRole('button', { name: /Messages/ })).toBeNull();
  await act(async () =>
    fireEvent.click(screen.getByRole('button', { name: 'Messages with Sam Lee, 2 new messages' })),
  );
  expect(within(screen.getByRole('dialog')).getByRole('heading', { name: 'Sam Lee' })).toBeTruthy();
  expect(getMessages).toHaveBeenCalledWith(token, 9);
});

test('inviting says it was sent, the same for anyone, and loads the list again', async () => {
  render(<ClientsScreen token={token} />);
  await screen.findByText('Sam Lee');
  fireEvent.change(screen.getByLabelText('Client’s email'), { target: { value: 'new@x.com' } });
  // Leaving the box ends "still typing", as a pause would, so a blank box would now show its error
  fireEvent.blur(screen.getByLabelText('Client’s email'));
  await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Invite' })));
  expect(inviteClient).toHaveBeenCalledWith(token, 'new@x.com');
  expect(screen.getByRole('status').textContent).toMatch(/^Invite sent to new@x\.com\./);
  expect(screen.getByLabelText('Client’s email').value).toBe('');
  expect(
    screen.queryByText('Enter your email address.'),
    'the emptied box is a fresh one',
  ).toBeNull();
  expect(getClients).toHaveBeenCalledTimes(2);
});

test("End coaching asks first, and only the dialog's End ends it", async () => {
  render(<ClientsScreen token={token} />);
  await screen.findByText('Sam Lee');
  pressEnd();
  const dialog = screen.getByRole('dialog');
  expect(within(dialog).getByText('Stop coaching Sam Lee?')).toBeTruthy();
  expect(endClient).not.toHaveBeenCalled();
  await act(async () => fireEvent.click(within(dialog).getByRole('button', { name: 'End' })));
  expect(endClient).toHaveBeenCalledWith(token, 9);
  expect(screen.queryByRole('dialog')).toBeNull();
});

test('a failed End closes the dialog and shows why on the page', async () => {
  endClient.mockRejectedValueOnce(new Error('No signal.'));
  render(<ClientsScreen token={token} />);
  await screen.findByText('Sam Lee');
  pressEnd();
  await act(async () =>
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'End' })),
  );
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(await screen.findByText('No signal.')).toBeTruthy();
});
