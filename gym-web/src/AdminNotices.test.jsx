import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, expect, test, vi } from 'vitest';
import {
  addUpcoming,
  endAnnouncement,
  getAnnouncement,
  getUpcoming,
  postAnnouncement,
  removeUpcoming,
} from './api';
import AdminNotices from './AdminNotices';
import { forgetLoads } from './useLoad';
import { ComingUp } from './WhatsNew';

vi.mock('./api', () => ({
  getAnnouncement: vi.fn(),
  getUpcoming: vi.fn(),
  postAnnouncement: vi.fn(),
  endAnnouncement: vi.fn(() => Promise.resolve()),
  addUpcoming: vi.fn(),
  removeUpcoming: vi.fn(() => Promise.resolve()),
}));

const HEALTH = { id: 1, title: 'Apple Health', body: 'Workouts go to the Health app.' };
const SHARE = { id: 2, title: 'Share a workout', body: 'Send a friend a link.' };

beforeEach(() => {
  // Each test's answers, not the last test's kept ones
  forgetLoads();
  getAnnouncement.mockResolvedValue(null);
  getUpcoming.mockResolvedValue([HEALTH, SHARE]);
});

const tap = (name, inside = document.body) =>
  fireEvent.click(within(inside).getByRole('button', { name }));
const type = (label, value) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });

test('the cards say what is live, and posting an announcement shows it as live', async () => {
  render(<AdminNotices token="t" />);
  await screen.findByText('None live');
  await screen.findByText('2 items');
  postAnnouncement.mockResolvedValue({
    id: 9,
    title: 'Grams',
    body: 'Log food in grams.',
    postedAt: '2026-12-16T09:00:00Z',
  });

  tap(/What’s new/);
  const sheet = screen.getByRole('dialog', { name: 'What’s new' });
  within(sheet).getByText('Nothing live. Post one when you release something new.');
  tap('New', sheet);
  // Both boxes are needed: the browser stops Post on an empty one
  expect(screen.getByLabelText('Title').validity.valid).toBe(false);
  type('Title', 'Grams');
  type('Message', 'Log food in grams.');
  tap('Post', sheet);

  await within(sheet).findByText('Live');
  expect(postAnnouncement).toHaveBeenCalledWith('t', {
    title: 'Grams',
    body: 'Log food in grams.',
  });
  within(sheet).getByText('Log food in grams.');
  expect(screen.getByText('Live', { selector: '.fold-note' })).toBeTruthy();
});

test('taking the live one down asks first', async () => {
  getAnnouncement.mockResolvedValue({
    id: 3,
    title: 'Water',
    body: 'Track water.',
    postedAt: '2026-12-01T09:00:00Z',
  });
  render(<AdminNotices token="t" />);
  await screen.findByText('Live');
  tap(/What’s new/);
  tap('Take down');
  const confirm = screen.getByRole('dialog', { name: 'Take it down?' });
  expect(endAnnouncement).not.toHaveBeenCalled();
  tap('Take down', confirm);
  await screen.findByText('Taken down. Members who hadn’t seen it won’t now.');
  expect(endAnnouncement).toHaveBeenCalledWith('t');
});

test("What's coming up: an admin adds and removes items", async () => {
  render(<AdminNotices token="t" />);
  await screen.findByText('2 items');
  tap(/What’s coming up/);
  const sheet = screen.getByRole('dialog', { name: 'What’s coming up' });
  addUpcoming.mockResolvedValue({ id: 5, title: 'Rest reminders', body: 'A nudge.' });

  tap('Add', sheet);
  type('Title', 'Rest reminders');
  type('One line about it', 'A nudge.');
  // The heading's Add hides while the form is open, so this is the form's
  tap('Add', sheet);
  await within(sheet).findByText('Rest reminders');
  expect(addUpcoming).toHaveBeenCalledWith('t', { title: 'Rest reminders', body: 'A nudge.' });

  tap('Remove Apple Health', sheet);
  await waitFor(() => expect(within(sheet).queryByText('Apple Health')).toBeNull());
  expect(removeUpcoming).toHaveBeenCalledWith('t', 1);
});

test("members see What's coming up, or that nothing is announced", async () => {
  const { unmount } = render(<ComingUp token="t" onClose={() => {}} />);
  await screen.findByText('Share a workout');
  screen.getByText('Workouts go to the Health app.');
  unmount();

  getUpcoming.mockResolvedValue([]);
  render(<ComingUp token="t2" onClose={() => {}} />);
  await screen.findByText('Nothing announced yet.');
});
