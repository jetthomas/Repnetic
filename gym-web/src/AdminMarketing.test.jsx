import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { expect, test, vi } from 'vitest';
import AdminMarketing from './AdminMarketing';
import { getMarketing } from './api';

vi.mock('./api', () => ({ getMarketing: vi.fn() }));

const at = '2026-12-28T00:00:00Z';

test('lists who said yes and who never to email, and copies each for BCC', async () => {
  const writeText = vi.fn(() => Promise.resolve());
  vi.stubGlobal('navigator', { clipboard: { writeText } });
  getMarketing.mockResolvedValue({
    optedIn: [
      { email: 'ana@x.com', at },
      { email: 'sam@x.com', at },
    ],
    optedOut: [{ email: 'gym@x.com', at }],
  });
  await act(async () => render(<AdminMarketing token="t" />));
  fireEvent.click(screen.getByRole('button', { name: /Marketing emails.*2 said yes/ }));
  expect(
    within(screen.getByRole('region', { name: 'Never email' })).getByText('gym@x.com'),
  ).toBeTruthy();
  const copy = (name) => act(async () => fireEvent.click(screen.getByRole('button', { name })));
  await copy('Copy the addresses that said yes');
  expect(writeText).toHaveBeenLastCalledWith('ana@x.com, sam@x.com');
  expect(screen.getByText(/Paste them into BCC/)).toBeTruthy();
  await copy('Copy the ending');
  expect(writeText.mock.lastCall[0]).toMatch(/Unsubscribe: https:\/\/repnetic\.app\/unsubscribe/);
  vi.unstubAllGlobals();
});

test('nobody yet: nothing to copy but the ending', async () => {
  getMarketing.mockResolvedValue({ optedIn: [], optedOut: [] });
  await act(async () => render(<AdminMarketing token="t" />));
  fireEvent.click(screen.getByRole('button', { name: /Marketing emails/ }));
  expect(screen.getByText(/Nobody yet/)).toBeTruthy();
  expect(screen.getAllByRole('button', { name: /^Copy/ })).toHaveLength(1);
});

test('takes out of a pasted list anyone who unsubscribed, even since the pop-up opened', async () => {
  const writeText = vi.fn(() => Promise.resolve());
  vi.stubGlobal('navigator', { clipboard: { writeText } });
  getMarketing.mockResolvedValue({ optedIn: [], optedOut: [] });
  await act(async () => render(<AdminMarketing token="t" />));
  await act(async () => fireEvent.click(screen.getByRole('button', { name: /Marketing emails/ })));
  const box = screen.getByRole('textbox', { name: 'Your own list' });
  const paste = (value) => fireEvent.change(box, { target: { value } });
  const press = (name) => act(async () => fireEvent.click(screen.getByRole('button', { name })));

  paste('a@gym.com\nStop@gym.com\nb@gym.com');
  getMarketing.mockResolvedValue({ optedIn: [], optedOut: [{ email: 'stop@gym.com', at }] });
  await press('Check');
  expect(box.value).toBe('a@gym.com\nb@gym.com');
  expect(screen.getByText('2 left to email. Took out stop@gym.com.')).toBeTruthy();
  await press('Copy your own list');
  expect(writeText).toHaveBeenLastCalledWith('a@gym.com, b@gym.com');

  // Changed since: it has to be checked again before it can be copied
  paste('stop@gym.com');
  expect(screen.queryByRole('button', { name: 'Copy your own list' })).toBeNull();
  await press('Check');
  expect(screen.getByText('0 left to email. Took out stop@gym.com.')).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Copy your own list' })).toBeNull();

  // Not checked: the list stays as pasted, with nothing to copy
  paste('a@gym.com');
  getMarketing.mockRejectedValue(new Error('No connection'));
  await press('Check');
  expect(screen.getByText('No connection')).toBeTruthy();
  expect(box.value).toBe('a@gym.com');
  expect(screen.queryByRole('button', { name: 'Copy your own list' })).toBeNull();
  vi.unstubAllGlobals();
});
