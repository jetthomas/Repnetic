import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { toBlob } from 'html-to-image';
import { beforeEach, expect, test, vi } from 'vitest';
import { plannedDraft } from './Draft';
import saveFile from './saveFile';
import WorkoutDetail from './WorkoutDetail';

vi.mock('./api', () => ({
  getWorkout: vi.fn(() =>
    Promise.resolve({
      name: 'Push Day #1',
      date: '2026-12-05T09:00:00Z',
      durationSec: 3600,
      sets: 1,
      exercises: [{ name: 'Bench Press', sets: [{ weightKg: 80, reps: 8, type: null }] }],
    }),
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

const exportImage = async () => {
  render(<WorkoutDetail token="x.e30.y" id={1} onBack={() => {}} />);
  fireEvent.click(await screen.findByRole('button', { name: 'Export image' }));
};

test('Export image saves the share card as a PNG named after the workout', async () => {
  const png = new Blob(['png'], { type: 'image/png' });
  toBlob.mockResolvedValue(png);
  await exportImage();
  await waitFor(() => expect(saveFile).toHaveBeenCalledWith('push-day-1.png', 'image/png', png));
  expect(toBlob.mock.calls[0][0].className).toBe('share-card');
});

test('an image the browser could not make is an error, not an empty file', async () => {
  toBlob.mockResolvedValue(null);
  await exportImage();
  await screen.findByText("Couldn't make the image. Try again.");
  expect(saveFile).not.toHaveBeenCalled();
});

// Back during the load, then a new workout started: the late repeat must not replace it
test('Do this again starts the workout, unless Back was tapped while it loaded', async () => {
  const later = () => {
    let arrive;
    plannedDraft.mockReturnValueOnce(new Promise((r) => (arrive = r)));
    return (draft) => act(async () => arrive(draft));
  };
  const onRepeat = vi.fn();
  const doAgain = async () => {
    const view = render(
      <WorkoutDetail token="x.e30.y" id={1} onBack={() => {}} onRepeat={onRepeat} />,
    );
    fireEvent.click(await screen.findByRole('button', { name: 'Do this again' }));
    return view;
  };

  let arrive = later();
  const stayed = await doAgain();
  await arrive({ name: 'stayed' });
  expect(onRepeat).toHaveBeenCalledWith({ name: 'stayed' });
  stayed.unmount();

  onRepeat.mockClear();
  arrive = later();
  (await doAgain()).unmount();
  await arrive({ name: 'left' });
  expect(onRepeat).not.toHaveBeenCalled();
});
