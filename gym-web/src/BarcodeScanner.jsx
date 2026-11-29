import { useEffect, useEffectEvent, useRef, useState } from 'react';
// zxing-wasm comes with barcode-detector (it's the reader); ?url makes Vite copy the file into the build
import wasmUrl from 'zxing-wasm/reader/zxing_reader.wasm?url';
import { lensButtons, scannerCameras } from './cameras';
import ErrorMsg from './ErrorMsg';

// The reader's WASM file from this site, not the library's default CDN, so scanning doesn't depend on
// a server we don't run. At the top: every open passes the same function, so it isn't loaded again
const locateFile = (path, prefix) => (path.endsWith('.wasm') ? wasmUrl : prefix + path);
const SAVED_CAMERA = 'scan-camera';
// What to tell the member when the camera won't open, by the error's name. Anything else (including
// the reader not downloading) gets plain words and a way out instead of the browser's own text
const CAMERA_ERRORS = {
  NotAllowedError: 'Allow camera access in Settings, or type the food in.',
  NotFoundError: 'Camera not found.',
  NotReadableError: 'Camera is being used by another application.',
};

// Plus: shows the back camera and reports the first food barcode it reads.
// Safari has no built-in BarcodeDetector, so this uses the barcode-detector ponyfill (zxing-wasm).
// It's loaded only when the scanner opens, so it doesn't slow down the rest of the app
export default function BarcodeScanner({ onCode }) {
  const video = useRef(null);
  const [error, setError] = useState('');
  const [cameras, setCameras] = useState([]); // what the picker offers (cameras.js)
  // The camera the member picked last time on this phone; '' = the browser's back camera
  const [picked, setPicked] = useState(() => localStorage.getItem(SAVED_CAMERA) ?? '');
  // The camera showing now. Kept apart from `picked`: the effect reopens the camera when `picked`
  // changes, so storing the first camera there would open it a second time
  const [showing, setShowing] = useState('');
  // Always calls the latest onCode without restarting the camera when the parent re-renders
  const found = useEffectEvent((code) => onCode(code));

  useEffect(() => {
    const el = video.current;
    let stream;
    let timer;
    let stopped = false;
    let busy = false;

    async function start() {
      // No navigator.mediaDevices outside HTTPS (or localhost): this throws, and failed() says so
      stream = await navigator.mediaDevices.getUserMedia({
        video: picked ? { deviceId: { exact: picked } } : { facingMode: { ideal: 'environment' } },
        audio: false,
      });
      // Closed before the camera opened: let it go straight away
      if (stopped) return stream.getTracks().forEach((t) => t.stop());
      const track = stream.getVideoTracks()[0];
      // Keep refocusing as the packet moves, where the phone lets a page ask (Chrome on Android).
      // iPhones always do; their main lens just can't focus very close, which is what 0.5× is for
      if (track?.getCapabilities?.().focusMode?.includes('continuous')) {
        track.applyConstraints({ advanced: [{ focusMode: 'continuous' }] }).catch(() => {});
      }
      // Cameras only have labels once access is allowed, so they're listed after it opens
      const id = track?.getSettings().deviceId ?? '';
      const devices = await navigator.mediaDevices.enumerateDevices();
      if (stopped) return;
      setShowing(id);
      setCameras(scannerCameras(devices, id));
      el.srcObject = stream;
      // A failed play() isn't fatal: autoPlay starts the feed too, and the reader waits for a frame
      el.play().catch(() => {});
      const { BarcodeDetector, prepareZXingModule } = await import('barcode-detector/ponyfill');
      if (stopped) return;
      prepareZXingModule({ overrides: { locateFile } });
      // The barcodes on food packets: EAN-13 and EAN-8 worldwide, UPC-A and UPC-E in North America
      const detector = new BarcodeDetector({ formats: ['ean_13', 'ean_8', 'upc_a', 'upc_e'] });
      // Four looks a second is plenty for a packet held still, and easy on the battery
      timer = setInterval(() => look(detector), 250);
    }

    // One look at the camera for a barcode
    async function look(detector) {
      // readyState 2 = a frame is ready; detect() throws on a video with no frame yet
      if (busy || el.readyState < 2) return;
      busy = true;
      try {
        const [barcode] = await detector.detect(el);
        if (!barcode?.rawValue || stopped) return;
        stopped = true;
        clearInterval(timer);
        found(barcode.rawValue);
      } catch {
        // The reader itself failed (e.g. its WASM file didn't download): stop rather than retry
        // 4 times a second, and let the camera go, since nothing is using it now
        stopped = true;
        clearInterval(timer);
        stream.getTracks().forEach((t) => t.stop());
        setError("Couldn't read barcodes. Please type the food instead.");
      } finally {
        busy = false;
      }
    }

    // The camera didn't open, or the reader didn't download
    function failed(err) {
      if (stopped) return;
      if (err.name === 'OverconstrainedError' && picked) {
        // The camera kept from last time is gone (or its id changed): back to the default one
        localStorage.removeItem(SAVED_CAMERA);
        setPicked('');
        return;
      }
      setError(CAMERA_ERRORS[err.name] ?? "Couldn't start the scanner. Type the food in instead.");
    }

    start().catch(failed);
    return () => {
      stopped = true;
      clearInterval(timer);
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, [picked]);

  function pick(deviceId) {
    setError('');
    setPicked(deviceId);
    localStorage.setItem(SAVED_CAMERA, deviceId);
  }
  // The one just picked straight away, not the old one until the new one opens
  const current = picked || showing;

  return (
    <div className="scanner">
      {/* muted + playsInline: iPhones only play a camera feed inside the page with both */}
      <video
        ref={video}
        className="scanner-video"
        muted
        playsInline
        autoPlay
        aria-label="Barcode scanner camera"
      />
      {/* Like a phone's camera app: 0.5×, 1×, Zoom (cameras.js) */}
      {cameras.length > 1 && (
        <div className="lens-picker" role="group" aria-label="Camera">
          {lensButtons(cameras).map((c) => (
            <button
              key={c.deviceId}
              className="lens-btn"
              type="button"
              aria-label={c.label}
              aria-pressed={c.deviceId === current}
              onClick={() => pick(c.deviceId)}
            >
              {c.text}
            </button>
          ))}
        </div>
      )}
      <p className="hint">Hold the barcode inside the frame.</p>
      <ErrorMsg>{error}</ErrorMsg>
    </div>
  );
}
