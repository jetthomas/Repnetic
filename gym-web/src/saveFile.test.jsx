import { expect, onTestFinished, test, vi } from 'vitest';
import saveFile from './saveFile';

const download = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
URL.createObjectURL = () => 'blob:x';

test("a picture to share opens a phone browser's share sheet, or downloads if that's too late", async () => {
  onTestFinished(() => vi.unstubAllGlobals());
  const share = vi.fn(() => Promise.resolve());
  vi.stubGlobal('navigator', { canShare: () => true, share });
  const pointer = (coarse) => vi.stubGlobal('matchMedia', () => ({ matches: coarse }));
  const save = (toShare) => saveFile('a.png', 'image/png', 'x', toShare);

  // A computer, and every other export on a phone, download as before
  pointer(false);
  await save(true);
  pointer(true);
  await save();
  expect([share.mock.calls.length, download.mock.calls.length]).toEqual([0, 2]);

  await save(true);
  // Closing the sheet downloads nothing
  share.mockRejectedValueOnce(new DOMException('', 'AbortError'));
  await save(true);
  expect([share.mock.calls.length, download.mock.calls.length]).toEqual([2, 2]);

  share.mockRejectedValueOnce(new DOMException('', 'NotAllowedError'));
  await save(true);
  expect(download).toHaveBeenCalledTimes(3);
});
