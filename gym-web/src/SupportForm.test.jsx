import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { expect, test, vi } from 'vitest';
import { sendSupport } from './api';
import SupportForm from './SupportForm';

vi.mock('./api', () => ({ sendSupport: vi.fn(() => Promise.resolve()) }));

const box = () => screen.getByLabelText('What went wrong?');
const send = () => fireEvent.click(screen.getByRole('button', { name: 'Send' }));

test('a blank message is stopped before it is sent', () => {
  render(<SupportForm token="t" email="jet@example.com" />);
  fireEvent.change(box(), { target: { value: '   ' } });
  send();
  expect(screen.getByText('Write what went wrong.')).toBeTruthy();
  expect(sendSupport).not.toHaveBeenCalled();
});

test('a message is sent, the box empties, and the member is told where the reply goes', async () => {
  render(<SupportForm token="t" email="jet@example.com" />);
  expect(screen.getByText('We’ll reply to jet@example.com.')).toBeTruthy();
  fireEvent.change(box(), { target: { value: 'The timer stops when my phone locks.' } });
  fireEvent.blur(box()); // a tap on Send takes the focus off the box
  send();
  await screen.findByText('Sent. We’ll get back to you by email.');
  expect(sendSupport).toHaveBeenCalledWith('t', 'The timer stops when my phone locks.');
  expect(box().value).toBe('');
  expect(screen.queryByText('Write what went wrong.'), 'emptied because it went').toBeNull();
  // Send again on the emptied box: now it says so, and nothing goes
  send();
  expect(screen.getByText('Write what went wrong.')).toBeTruthy();
  expect(screen.queryByText('Sent. We’ll get back to you by email.')).toBeNull();
  expect(sendSupport).toHaveBeenCalledTimes(1);
});

test('what was typed while it was sending stays once it has gone', async () => {
  let done;
  sendSupport.mockImplementationOnce(() => new Promise((resolve) => (done = resolve)));
  render(<SupportForm token="t" email="jet@example.com" />);
  fireEvent.change(box(), { target: { value: 'The timer stops.' } });
  send();
  fireEvent.change(box(), { target: { value: 'The timer stops. Also the chart is blank.' } });
  done();
  await screen.findByText('Sent. We’ll get back to you by email.');
  expect(sendSupport).toHaveBeenCalledWith('t', 'The timer stops.');
  expect(box().value).toBe('The timer stops. Also the chart is blank.');
});

test("the server's reason shows when it refuses, and what was typed stays", async () => {
  sendSupport.mockRejectedValueOnce(new Error("You've sent a few already. Try again in an hour."));
  render(<SupportForm token="t" email="jet@example.com" />);
  fireEvent.change(box(), { target: { value: 'Hello?' } });
  send();
  await screen.findByText("You've sent a few already. Try again in an hour.");
  expect(box().value).toBe('Hello?');
  await waitFor(() => expect(screen.getByRole('button', { name: 'Send' }).disabled).toBe(false));
});

test('an idea is sent as one, and the box asks for it', async () => {
  render(<SupportForm token="t" email="jet@example.com" />);
  fireEvent.click(screen.getByLabelText('An idea'));
  fireEvent.change(screen.getByLabelText('What would you like to see?'), {
    target: { value: 'A darker chart.' },
  });
  send();
  await screen.findByText('Sent. We’ll get back to you by email.');
  expect(sendSupport).toHaveBeenLastCalledWith('t', 'Idea: A darker chart.');
});
