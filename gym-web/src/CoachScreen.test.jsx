import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { expect, test, vi } from 'vitest';
import CoachScreen from './CoachScreen';

// As the API signs them: the app reads whose it is
const token = `x.${btoa(JSON.stringify({ sub: 7 }))}.y`;
vi.mock('./api', () => ({
  getMyCoach: vi.fn(() =>
    Promise.resolve({ invites: [], active: { id: 5, name: 'Pat', since: '2026-12-01' } }),
  ),
  answerCoach: vi.fn(() => Promise.reject(new Error('No signal.'))),
}));

test('a failed End closes the dialog and shows why on the page', async () => {
  const onChanged = vi.fn();
  render(<CoachScreen token={token} unread={[]} onChanged={onChanged} />);
  fireEvent.click(await screen.findByRole('button', { name: 'End coaching' }));
  await act(async () =>
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'End' })),
  );
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(await screen.findByText('No signal.')).toBeTruthy();
  expect(onChanged).not.toHaveBeenCalled();
});
