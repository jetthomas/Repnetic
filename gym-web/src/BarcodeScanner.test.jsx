import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import BarcodeScanner from './BarcodeScanner';

// The reader: each test sets what detect() finds
const reader = vi.hoisted(() => ({ detect: null, prepare: null }));
vi.mock('barcode-detector/ponyfill', () => ({
  prepareZXingModule: (...args) => reader.prepare(...args),
  BarcodeDetector: class {
    detect(video) {
      return reader.detect(video);
    }
  },
}));

const iPhone = [
  'Front Camera',
  'Back Camera',
  'Back Ultra Wide Camera',
  'Back Telephoto Camera',
  'Back Triple Camera',
].map((label) => ({ kind: 'videoinput', deviceId: label, label }));

// A camera stream whose track says which camera it is, and can be checked for stop()
const streamFor = (deviceId, focusModes) => {
  const track = {
    stop: vi.fn(),
    getSettings: () => ({ deviceId }),
    applyConstraints: vi.fn(async () => {}),
    // As Chrome on Android lists them; iPhones list none
    getCapabilities: () => (focusModes ? { focusMode: focusModes } : {}),
  };
  return { track, getTracks: () => [track], getVideoTracks: () => [track] };
};
let streams;
let getUserMedia;

beforeEach(() => {
  streams = [];
  getUserMedia = vi.fn(async ({ video }) => {
    const s = streamFor(video.deviceId?.exact ?? 'Back Camera');
    streams.push(s);
    return s;
  });
  Object.defineProperty(navigator, 'mediaDevices', {
    configurable: true,
    value: { getUserMedia, enumerateDevices: async () => iPhone },
  });
  // jsdom plays no video: pretend a frame is always ready
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue();
  vi.spyOn(HTMLMediaElement.prototype, 'readyState', 'get').mockReturnValue(4);
  // srcObject is a real stream in a browser; jsdom only needs to keep it
  Object.defineProperty(HTMLMediaElement.prototype, 'srcObject', {
    configurable: true,
    writable: true,
    value: null,
  });
  reader.prepare = vi.fn();
  reader.detect = vi.fn(async () => []);
});
afterEach(() => delete navigator.mediaDevices);

test('reports the first barcode it reads, once, using the reader file from this site', async () => {
  reader.detect = vi.fn(async () => [{ rawValue: '4006381333931' }]);
  const onCode = vi.fn();
  render(<BarcodeScanner onCode={onCode} />);
  await waitFor(() => expect(onCode).toHaveBeenCalledWith('4006381333931'));
  await new Promise((r) => setTimeout(r, 600)); // two more looks' worth of time
  expect(onCode).toHaveBeenCalledTimes(1);
  const { locateFile } = reader.prepare.mock.calls[0][0].overrides;
  expect(locateFile('zxing_reader.wasm', 'https://cdn/')).not.toContain('cdn');
  expect(locateFile('other.js', 'https://cdn/')).toBe('https://cdn/other.js');
});

test('lens buttons on the picture, one per back lens; the one tapped opens and is remembered', async () => {
  render(<BarcodeScanner onCode={vi.fn()} />);
  const lenses = await screen.findByRole('group', { name: 'Camera' });
  const buttons = within(lenses).getAllByRole('button');
  expect(buttons.map((b) => b.textContent)).toEqual(['0.5×', '1×', 'Zoom']);
  expect(buttons.map((b) => b.className)).toEqual(['lens-btn', 'lens-btn', 'lens-btn']);
  const pressed = () => buttons.filter((b) => b.getAttribute('aria-pressed') === 'true');
  expect(pressed().map((b) => b.textContent)).toEqual(['1×'], 'the camera that opened');
  fireEvent.click(screen.getByRole('button', { name: 'Back Ultra Wide Camera' }));
  expect(pressed().map((b) => b.textContent)).toEqual(['0.5×'], 'straight away');
  await waitFor(() =>
    expect(getUserMedia).toHaveBeenLastCalledWith({
      video: { deviceId: { exact: 'Back Ultra Wide Camera' } },
      audio: false,
    }),
  );
  expect(streams[0].track.stop).toHaveBeenCalled(); // the first camera is let go
  expect(localStorage.getItem('scan-camera')).toBe('Back Ultra Wide Camera');
});

test('no lens buttons when there is only one camera', async () => {
  navigator.mediaDevices.enumerateDevices = async () => iPhone.slice(0, 2); // front + one back
  render(<BarcodeScanner onCode={vi.fn()} />);
  await waitFor(() => expect(getUserMedia).toHaveBeenCalled());
  await new Promise((r) => setTimeout(r, 50));
  expect(screen.queryByRole('group', { name: 'Camera' })).toBeNull();
});

test("a remembered camera that's gone falls back to the default, quietly", async () => {
  localStorage.setItem('scan-camera', 'Gone Camera');
  getUserMedia.mockImplementationOnce(async () => {
    throw Object.assign(new Error('no such camera'), { name: 'OverconstrainedError' });
  });
  render(<BarcodeScanner onCode={vi.fn()} />);
  await waitFor(() =>
    expect(getUserMedia).toHaveBeenLastCalledWith({
      video: { facingMode: { ideal: 'environment' } },
      audio: false,
    }),
  );
  expect(localStorage.getItem('scan-camera')).toBeNull();
  expect(screen.queryByRole('alert')).toBeNull();
});

test('when the reader fails, it says so and lets the camera go', async () => {
  reader.detect = vi.fn(async () => {
    throw new Error('wasm failed to load');
  });
  render(<BarcodeScanner onCode={vi.fn()} />);
  expect((await screen.findByRole('alert')).textContent).toBe(
    "Couldn't read barcodes. Please type the food instead.",
  );
  expect(streams[0].track.stop).toHaveBeenCalled();
});

test.each([
  ['NotAllowedError', 'Allow camera access in Settings, or type the food in.'],
  ['NotReadableError', 'Camera is being used by another application.'],
  ['TypeError', "Couldn't start the scanner. Type the food in instead."],
])('a camera that fails with %s is explained in plain words', async (name, message) => {
  getUserMedia.mockImplementationOnce(async () => {
    throw Object.assign(new Error('browser text'), { name });
  });
  render(<BarcodeScanner onCode={vi.fn()} />);
  expect((await screen.findByRole('alert')).textContent).toBe(message);
});

test('closing the scanner lets the camera go', async () => {
  const { unmount } = render(<BarcodeScanner onCode={vi.fn()} />);
  await screen.findByRole('group', { name: 'Camera' });
  unmount();
  expect(streams[0].track.stop).toHaveBeenCalled();
});

test('asks for continuous autofocus where the camera offers it, and leaves it alone where not', async () => {
  getUserMedia.mockImplementationOnce(async () => {
    const s = streamFor('Back Camera', ['manual', 'single-shot', 'continuous']);
    streams.push(s);
    return s;
  });
  const first = render(<BarcodeScanner onCode={vi.fn()} />);
  await waitFor(() =>
    expect(streams[0].track.applyConstraints).toHaveBeenCalledWith({
      advanced: [{ focusMode: 'continuous' }],
    }),
  );
  first.unmount();
  render(<BarcodeScanner onCode={vi.fn()} />); // an iPhone: no focus modes to ask for
  await screen.findByRole('group', { name: 'Camera' });
  expect(streams[1].track.applyConstraints).not.toHaveBeenCalled();
});
