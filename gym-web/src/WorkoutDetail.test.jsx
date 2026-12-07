import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { toBlob } from 'html-to-image';
import { beforeEach, expect, test, vi } from 'vitest';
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
