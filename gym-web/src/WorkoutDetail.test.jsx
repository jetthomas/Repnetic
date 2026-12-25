import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { toBlob } from 'html-to-image';
import { beforeEach, expect, test, vi } from 'vitest';
import { deleteWorkout } from './api';
import { clearDraft, plannedDraft, saveDraft } from './Draft';
import { loadLibrary } from './exerciseCache';
import { userIdOf } from './outbox';
import saveFile from './saveFile';
import WorkoutDetail from './WorkoutDetail';

vi.mock('./api', () => ({
  deleteWorkout: vi.fn(),
  getWorkout: vi.fn(() =>
    Promise.resolve({
      name: 'Push Day #1',
      date: '2026-12-05T09:00:00Z',
      durationSec: 3600,
      sets: 1,
      exercises: [
        { exerciseId: 7, name: 'Bench Press', sets: [{ weightKg: 80, reps: 8, type: null }] },
      ],
    }),
  ),
}));
// The library the card's body is filled in from
vi.mock('./exerciseCache', () => ({
  loadLibrary: vi.fn(() =>
    Promise.resolve([{ id: 7, primaryMuscles: ['chest'], secondaryMuscles: ['triceps'] }]),
  ),
}));
// jsdom can't draw, so the picture is faked; saving goes through saveFile (share sheet in the apps)
vi.mock('html-to-image', () => ({ toBlob: vi.fn() }));
vi.mock('./saveFile', () => ({ default: vi.fn(() => Promise.resolve()) }));
// Last time's numbers are fetched for a repeat; here the test says when they arrive
vi.mock('./Draft', async (importOriginal) => ({
  ...(await importOriginal()),
  plannedDraft: vi.fn(),
}));
beforeEach(() => {
  HTMLImageElement.prototype.decode = () => Promise.resolve();
});

// The lesser actions are in the ⋯ menu
const fromMenu = async (label) => {
  fireEvent.click(await screen.findByRole('button', { name: /^More for / }));
  fireEvent.click(screen.getByRole('button', { name: label }));
};

const exportImage = async () => {
  render(<WorkoutDetail token="x.e30.y" id={1} onBack={() => {}} />);
  await fromMenu('Export image');
};

test('Export image saves the share card as a PNG named after the workout', async () => {
  const png = new Blob(['png'], { type: 'image/png' });
  toBlob.mockResolvedValue(png);
  await exportImage();
  await waitFor(() =>
    expect(saveFile).toHaveBeenCalledWith('push-day-1.png', 'image/png', png, undefined),
  );
  expect(toBlob.mock.calls[0][0].className).toBe('share-card');
  expect(toBlob.mock.calls[0][0].querySelector('.share-body')).not.toBeNull();
});

test('while the image is made, a line says so, as the button did before it moved to the menu', async () => {
  let done;
  toBlob.mockReturnValue(new Promise((r) => (done = r)));
  await exportImage();
  expect((await screen.findByRole('status')).textContent).toBe('Preparing the image…');
  await act(async () => done(new Blob(['png'], { type: 'image/png' })));
  await waitFor(() => expect(screen.queryByText('Preparing the image…')).toBeNull());
});

test('with no library to fill it in, the image is still made, without the body', async () => {
  loadLibrary.mockRejectedValueOnce(new Error('offline'));
  toBlob.mockResolvedValue(new Blob(['png'], { type: 'image/png' }));
  await exportImage();
  await waitFor(() => expect(saveFile).toHaveBeenCalled());
  expect(toBlob.mock.lastCall[0].querySelector('.share-body')).toBeNull();
});

// The share sheet opens only within a few seconds of the tap, so nothing slow may come first
test('with the library still loading, the image is made at once, without the body', async () => {
  loadLibrary.mockReturnValueOnce(new Promise(() => {}));
  toBlob.mockResolvedValue(new Blob(['png'], { type: 'image/png' }));
  await exportImage();
  await waitFor(() => expect(saveFile).toHaveBeenCalled());
  expect(toBlob.mock.lastCall[0].querySelector('.share-body')).toBeNull();
});

test('an image the browser could not make is an error, not an empty file', async () => {
  toBlob.mockResolvedValue(null);
  await exportImage();
  await screen.findByText("Couldn't make the image. Try again.");
  expect(saveFile).not.toHaveBeenCalled();
});

// plannedDraft answers when the test says: returns arrive(draft)
const later = () => {
  let arrive;
  plannedDraft.mockReturnValueOnce(new Promise((r) => (arrive = r)));
  return (draft) => act(async () => arrive(draft));
};
const doAgain = async (onRepeat) => {
  const view = render(
    <WorkoutDetail token="x.e30.y" id={1} onBack={() => {}} onRepeat={onRepeat} />,
  );
  fireEvent.click(await screen.findByRole('button', { name: 'Do this again' }));
  return view;
};

// Back during the load, then a new workout started: the late repeat must not replace it
test('Do this again starts the workout, unless Back was tapped while it loaded', async () => {
  const onRepeat = vi.fn();
  let arrive = later();
  const stayed = await doAgain(onRepeat);
  await arrive({ name: 'stayed' });
  expect(onRepeat).toHaveBeenCalledWith({ name: 'stayed' });
  stayed.unmount();

  onRepeat.mockClear();
  arrive = later();
  (await doAgain(onRepeat)).unmount();
  await arrive({ name: 'left' });
  expect(onRepeat).not.toHaveBeenCalled();
});

test('a workout started in another tab while Do this again loaded is kept', async () => {
  const onRepeat = vi.fn();
  const arrive = later();
  await doAgain(onRepeat);
  saveDraft(userIdOf('x.e30.y'), { exercises: [] });
  await arrive({ name: 'repeat' });
  expect(onRepeat).not.toHaveBeenCalled();
  expect(screen.getByText('Finish or discard the workout in progress first.')).toBeTruthy();
  clearDraft(userIdOf('x.e30.y'));
});

const deleteIt = async (onBack) => {
  render(<WorkoutDetail token="x.e30.y" id={1} onBack={onBack} />);
  await fromMenu('Delete');
  const dialog = within(screen.getByRole('dialog'));
  await act(async () => fireEvent.click(dialog.getByRole('button', { name: 'Delete' })));
};

test('Delete removes the workout after a yes, then goes back', async () => {
  deleteWorkout.mockResolvedValueOnce();
  const onBack = vi.fn();
  await deleteIt(onBack);
  expect(deleteWorkout).toHaveBeenCalledWith('x.e30.y', 1);
  expect(onBack).toHaveBeenCalled();
});

test('a delete that fails stays on the workout and says why', async () => {
  deleteWorkout.mockRejectedValueOnce(new Error("Couldn't connect."));
  const onBack = vi.fn();
  await deleteIt(onBack);
  expect(screen.getByRole('alert').textContent).toBe("Couldn't connect.");
  expect(onBack).not.toHaveBeenCalled();
});
