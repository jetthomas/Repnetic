import { act, fireEvent, render, screen } from '@testing-library/react';
import { expect, test, vi } from 'vitest';
import { unsubscribe } from './api';
import Unsubscribe from './Unsubscribe';

vi.mock('./api', () => ({ unsubscribe: vi.fn(() => Promise.resolve()) }));

const go = () =>
  act(async () => fireEvent.click(screen.getByRole('button', { name: 'Unsubscribe' })));

test('the address alone unsubscribes, and the page says so; a failure keeps the form', async () => {
  render(<Unsubscribe />);
  expect(document.title).toBe('Unsubscribe | Repnetic');
  fireEvent.change(screen.getByLabelText('Email address'), { target: { value: 'gym@x.com' } });
  unsubscribe.mockRejectedValueOnce(new Error("Couldn't connect."));
  await go();
  expect(screen.getByText("Couldn't connect.")).toBeTruthy();
  // Another way, should the page not work
  expect(screen.getByRole('link', { name: 'support@repnetic.app' })).toBeTruthy();

  await go();
  expect(unsubscribe).toHaveBeenLastCalledWith('gym@x.com');
  const title = screen.getByRole('heading', { name: "You're unsubscribed" });
  expect(document.activeElement).toBe(title);
  expect(screen.getByText('gym@x.com')).toBeTruthy();
});
