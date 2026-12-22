import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, expect, test, vi } from 'vitest';
import {
  deleteMessage,
  editMessage,
  getMessages,
  readMessages,
  reportChat,
  sendMessage,
} from './api';
import Chat from './Chat';
import { NEWS, forgetChats } from './messages';

vi.mock('./api', () => ({
  deleteMessage: vi.fn(),
  editMessage: vi.fn(),
  getMessages: vi.fn(),
  readMessages: vi.fn(() => Promise.resolve()),
  reportChat: vi.fn(() => Promise.resolve()),
  sendMessage: vi.fn(),
}));

const today = (h, m = 0) => new Date(new Date().setHours(h, m, 0, 0)).toISOString();
const msg = (id, mine, text, readAt = null) => ({
  id,
  mine,
  text,
  readAt,
  sendId: `s${id}`,
  sentAt: today(8, id),
});
const page = (messages, more = {}) => ({ messages, more: false, ended: false, ...more });
const onRead = vi.fn();
const open = async (props) => {
  let view;
  await act(async () => {
    view = render(
      <Chat token="t" id={4} name="Ben Oka" onRead={onRead} onClose={vi.fn()} {...props} />,
    );
  });
  return view;
};
const box = () => screen.getByLabelText('Message Ben');
const write = async (text) => {
  fireEvent.change(box(), { target: { value: text } });
  await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Send' })));
};
// Something happened in a chat (useUnread.js)
const news = () => act(async () => window.dispatchEvent(new Event(NEWS)));

beforeEach(() => {
  vi.clearAllMocks();
  forgetChats();
  getMessages.mockResolvedValue(page([]));
});
test('their new messages are marked read, and mine say Read, then Sent', async () => {
  getMessages.mockResolvedValue(
    page([msg(1, true, 'Hi', today(8, 30)), msg(2, false, 'Sore shoulder'), msg(3, true, 'Rest')]),
  );
  await open();
  expect(readMessages).toHaveBeenCalledWith('t', 4, 2);
  expect(onRead).toHaveBeenCalledWith(4);
  expect(screen.getAllByText('Today')).toHaveLength(1);
  expect(screen.getAllByText(/^Read /)).toHaveLength(1);
  expect(screen.getByText('Sent')).toBeTruthy();
  // The other one opens it: the next look says so
  getMessages.mockResolvedValue(page([msg(3, true, 'Rest', today(9))]));
  readMessages.mockClear();
  await news();
  expect(screen.queryByText('Sent')).toBeNull();
  expect(screen.getAllByText(/^Read /)).toHaveLength(1);
  expect(readMessages).not.toHaveBeenCalled();
});

test('a phone put away asks for nothing and reads nothing until it is back', async () => {
  const away = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
  await open();
  await news();
  expect(getMessages).not.toHaveBeenCalled();
  away.mockRestore();
  await act(async () => document.dispatchEvent(new Event('visibilitychange')));
  expect(getMessages).toHaveBeenCalledTimes(1);
});

test('a slow look that comes back last does not undo a newer one', async () => {
  await open();
  let slow;
  getMessages.mockImplementationOnce(() => new Promise((resolve) => (slow = resolve)));
  await news();
  getMessages.mockResolvedValueOnce(page([msg(1, false, 'New words', today(9))]));
  await news();
  await act(async () => slow(page([msg(1, false, 'Old words', today(9))])));
  expect(screen.getByText('New words')).toBeTruthy();
});

test('one that did not send stays, through closing the chat, and Try again sends the same one', async () => {
  sendMessage.mockRejectedValueOnce(new Error("Couldn't connect."));
  const { unmount } = await open();
  await write('  Leave it out  ');
  expect(screen.getByText('Not sent.')).toBeTruthy();
  expect(box().value).toBe('');
  fireEvent.change(box(), { target: { value: 'half typed' } });
  unmount();

  await open();
  expect(box().value).toBe('half typed');
  sendMessage.mockImplementation((_t, _id, text, sendId) =>
    Promise.resolve({ ...msg(7, true, text), sendId }),
  );
  await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Try again' })));
  const [first, second] = sendMessage.mock.calls;
  expect(second).toEqual(first);
  expect(first.slice(0, 3)).toEqual(['t', 4, 'Leave it out']);
  expect(screen.queryByText('Not sent.')).toBeNull();
  expect(screen.getAllByText('Leave it out')).toHaveLength(1);
});

test('one that arrived though its answer was lost shows once, as sent', async () => {
  sendMessage.mockRejectedValueOnce(new Error("Couldn't connect."));
  await open();
  await write('Hello');
  const sendId = sendMessage.mock.calls[0][3];
  getMessages.mockResolvedValue(page([{ ...msg(7, true, 'Hello'), sendId }]));
  await news();
  expect(screen.getAllByText('Hello')).toHaveLength(1);
  expect(screen.queryByText('Not sent.')).toBeNull();
});

test('a refused message says why, and can be deleted', async () => {
  sendMessage.mockRejectedValueOnce(Object.assign(new Error('Too many.'), { status: 429 }));
  await open();
  await write('Hello');
  expect(screen.getByText('Too many.')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
  expect(screen.queryByText('Hello')).toBeNull();
});

test('two sent quickly go one after the other', async () => {
  let answer;
  sendMessage.mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)));
  sendMessage.mockResolvedValueOnce(msg(9, true, 'Two'));
  await open();
  await write('One');
  await write('Two');
  expect(sendMessage).toHaveBeenCalledTimes(1);
  await act(async () => answer(msg(8, true, 'One')));
  expect(sendMessage).toHaveBeenCalledTimes(2);
});

test('Show earlier messages asks for the ones before the first', async () => {
  getMessages.mockResolvedValue(page([msg(5, false, 'Five', today(9))], { more: true }));
  await open();
  getMessages.mockResolvedValueOnce(page([msg(4, false, 'Four', today(9))]));
  await act(async () =>
    fireEvent.click(screen.getByRole('button', { name: 'Show earlier messages' })),
  );
  expect(getMessages).toHaveBeenLastCalledWith('t', 4, 5);
  expect(screen.getByText('Four')).toBeTruthy();
  await news();
  expect(screen.getByText('Four'), 'the next look keeps it').toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Show earlier messages' })).toBeNull();
});

test('ended: the client reads and cannot write; the PT is told, sees none of it and stops asking', async () => {
  getMessages.mockResolvedValue(page([msg(1, false, 'Bye', today(9))], { ended: true }));
  const { unmount } = await open();
  expect(screen.getByText('Bye')).toBeTruthy();
  expect(screen.queryByLabelText('Message Ben')).toBeNull();
  unmount();

  getMessages.mockResolvedValue(page([msg(1, false, 'Bye', today(9))]));
  await open();
  getMessages.mockRejectedValue(Object.assign(new Error('This chat has ended.'), { status: 404 }));
  await news();
  expect(screen.getByText('This chat has ended.')).toBeTruthy();
  expect(screen.queryByText('Bye')).toBeNull();
  expect(screen.queryByLabelText('Message Ben')).toBeNull();
  getMessages.mockClear();
  await news();
  expect(getMessages).not.toHaveBeenCalled();
});

test('Report asks first, then says it went', async () => {
  getMessages.mockResolvedValue(page([msg(1, false, 'Rude', today(9))]));
  await open();
  fireEvent.click(screen.getByRole('button', { name: 'Report' }));
  const dialog = screen.getByRole('dialog', { name: 'Report Ben Oka?' });
  fireEvent.change(within(dialog).getByLabelText(/What’s wrong/), { target: { value: 'Rude' } });
  expect(reportChat).not.toHaveBeenCalled();
  await act(async () =>
    fireEvent.click(within(dialog).getByRole('button', { name: 'Send report' })),
  );
  expect(reportChat).toHaveBeenCalledWith('t', 4, 'Rude');
  expect(screen.getByText(/^Report sent/)).toBeTruthy();
});

const menuFor = (text, action) => {
  fireEvent.click(screen.getByRole('button', { name: `More for “${text}”` }));
  fireEvent.click(screen.getByRole('button', { name: action }));
};

test('Edit warns, saves the new words, and leaves a half-typed message alone', async () => {
  getMessages.mockResolvedValue(
    page([msg(1, false, 'Hi', today(9)), msg(2, true, 'Bench 80', today(9)), msg(3, true, 'Ok?')]),
  );
  await open();
  expect(screen.queryByRole('button', { name: 'More for “Hi”' }), 'not theirs').toBeNull();
  fireEvent.change(box(), { target: { value: 'half typed' } });
  menuFor('Ok?', 'Edit');
  expect(screen.getByText(/Ben may have already seen this message/)).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  expect(box().value).toBe('half typed');

  menuFor('Bench 80', 'Edit');
  expect(screen.getByText(/Ben has already read this message/)).toBeTruthy();
  const editor = screen.getByLabelText('Edit your message');
  expect(editor.value).toBe('Bench 80');
  expect(document.activeElement).toBe(editor);
  fireEvent.change(editor, { target: { value: ' Bench 85 ' } });
  const save = () => act(async () => fireEvent.click(screen.getByRole('button', { name: 'Save' })));
  editMessage.mockRejectedValueOnce(new Error('No signal.'));
  await save();
  expect(screen.getByText('No signal.')).toBeTruthy();
  expect(editor.value, 'the new words are still here').toBe(' Bench 85 ');
  editMessage.mockResolvedValueOnce({ ...msg(2, true, 'Bench 85', today(9)), edited: true });
  await save();
  expect(editMessage).toHaveBeenLastCalledWith('t', 4, 2, 'Bench 85');
  expect(screen.getByText('Bench 85')).toBeTruthy();
  expect(screen.getByText('Edited')).toBeTruthy();
  expect(box().value).toBe('half typed');
});

test('Delete warns first, then the chat says it was deleted', async () => {
  getMessages.mockResolvedValue(page([msg(2, true, 'Wrong chat')]));
  deleteMessage.mockResolvedValue({ ...msg(2, true, ''), edited: true });
  await open();
  menuFor('Wrong chat', 'Delete');
  const dialog = screen.getByRole('dialog', { name: 'Delete this message?' });
  expect(within(dialog).getByText(/Ben may have already seen this message/)).toBeTruthy();
  expect(deleteMessage).not.toHaveBeenCalled();
  await act(async () => fireEvent.click(within(dialog).getByRole('button', { name: 'Delete' })));
  expect(deleteMessage).toHaveBeenCalledWith('t', 4, 2);
  expect(screen.queryByText('Wrong chat')).toBeNull();
  expect(screen.getByText('Message deleted')).toBeTruthy();
  expect(screen.queryByText('Sent')).toBeNull();
  expect(screen.queryByRole('button', { name: /^More for/ })).toBeNull();
});
