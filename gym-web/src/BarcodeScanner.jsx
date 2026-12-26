import { useEffect, useEffectEvent, useRef, useState } from 'react';
// zxing-wasm comes with barcode-detector (it's the reader); ?url makes Vite copy the file into the build
import wasmUrl from 'zxing-wasm/reader/zxing_reader.wasm?url';
import { Capacitor } from '@capacitor/core';
import { Haptics, NotificationType } from '@capacitor/haptics';
import { lensButtons, scannerCameras } from './cameras';
import ErrorMsg from './ErrorMsg';
import useModal from './useModal';
import { t } from './text';

// The reader's WASM file from this site, not the library's default CDN, so scanning doesn't depend on
// a server we don't run. At the top: every open passes the same function, so it isn't loaded again
const locateFile = (path, prefix) => (path.endsWith('.wasm') ? wasmUrl : prefix + path);
const SAVED_CAMERA = 'scan-camera';
// What to tell the member when the camera won't open, by the error's name. Anything else (including
// the reader not downloading) gets plain words and a way out instead of the browser's own text
const CAMERA_ERRORS = {
  NotAllowedError: t('barcodeScanner.allowCameraAccessInSettings'),
  NotFoundError: t('barcodeScanner.cameraNotFound'),
  NotReadableError: t('barcodeScanner.cameraIsBeingUsedBy'),
};

// Plus: the back camera over the whole screen, reporting the first food barcode it reads to `onCode`.
// onCode may answer false (the food database has no match): then it says so, and offers to scan again.
// Safari has no built-in BarcodeDetector, so this uses the barcode-detector ponyfill (zxing-wasm).
// It's loaded only when the scanner opens, so it doesn't slow down the rest of the app
export default function BarcodeScanner({ onCode, onClose }) {
  const ref = useModal();
  const video = useRef(null);
  const track = useRef(null); // the camera, for the torch
  const [error, setError] = useState('');
  const [read, setRead] = useState(false); // a barcode was read: a tick while it's looked up
  const [missing, setMissing] = useState(''); // a barcode the food database doesn't have
  const [attempt, setAttempt] = useState(0); // Scan again: one more, so the camera starts afresh
  const [torch, setTorch] = useState(null); // null = this camera has none (iPhones, most laptops)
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
      const cam = stream.getVideoTracks()[0];
      track.current = cam;
      setTorch(cam?.getCapabilities?.().torch ? false : null);
      // Keep refocusing as the packet moves, where the phone lets a page ask (Chrome on Android).
      // iPhones always do; their main lens just can't focus very close, which is what 0.5× is for
      if (cam?.getCapabilities?.().focusMode?.includes('continuous')) {
        cam.applyConstraints({ advanced: [{ focusMode: 'continuous' }] }).catch(() => {});
      }
      // Cameras only have labels once access is allowed, so they're listed after it opens
      const id = cam?.getSettings().deviceId ?? '';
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
        // A buzz in the iPhone app, so the member knows it read without looking at the screen
        if (Capacitor.isNativePlatform()) {
          Haptics.notification({ type: NotificationType.Success }).catch(() => {});
        }
        setRead(true);
        const code = barcode.rawValue;
        if ((await found(code)) === false) setMissing(code);
      } catch {
        // The reader itself failed (e.g. its WASM file didn't download): stop rather than retry
        // 4 times a second, and let the camera go, since nothing is using it now
        stopped = true;
        clearInterval(timer);
        stream.getTracks().forEach((t) => t.stop());
        setError(t('barcodeScanner.couldntReadBarcodesPleaseType'));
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
      setError(CAMERA_ERRORS[err.name] ?? t('barcodeScanner.couldntStartTheScannerType'));
    }

    start().catch(failed);
    return () => {
      stopped = true;
      clearInterval(timer);
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, [picked, attempt]);

  function scanAgain() {
    setMissing('');
    setRead(false);
    setAttempt((n) => n + 1);
  }

  function switchTorch() {
    track.current
      .applyConstraints({ advanced: [{ torch: !torch }] })
      .then(() => setTorch(!torch))
      .catch(() => {});
  }

  function pick(deviceId) {
    setError('');
    setPicked(deviceId);
    localStorage.setItem(SAVED_CAMERA, deviceId);
  }
  // The one just picked straight away, not the old one until the new one opens
  const current = picked || showing;

  return (
    <dialog ref={ref} className="scanner" aria-labelledby="scanner-title" onCancel={onClose}>
      {/* muted + playsInline: iPhones only play a camera feed inside the page with both */}
      <video
        ref={video}
        className="scanner-video"
        muted
        playsInline
        autoPlay
        // See-through: with none, the Android app draws a big play button until the camera starts
        poster="data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7"
        aria-label={t('barcodeScanner.barcodeScannerCamera')}
      />
      {/* The box to line the barcode up in: corners, a faint barcode and a moving line (CSS); a tick once read */}
      <div className={read ? 'scanner-frame read' : 'scanner-frame'} aria-hidden="true">
        {read && (
          <span className="scanner-tick">
            <svg viewBox="0 0 24 24" width="30" height="30">
              <path
                d="M5 12.5l4.5 4.5L19 7.5"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.75"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </span>
        )}
      </div>
      <div className="scanner-top">
        <button
          className="scanner-btn"
          type="button"
          aria-label={t('barcodeScanner.closeTheScanner')}
          onClick={onClose}
        >
          <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
            <path
              d="M6 6l12 12M18 6L6 18"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
            />
          </svg>
        </button>
        <h2 id="scanner-title">{t('barcodeScanner.scanABarcode')}</h2>
        {torch !== null && (
          <button
            className="scanner-btn"
            type="button"
            aria-label={t('barcodeScanner.torch')}
            aria-pressed={torch}
            onClick={switchTorch}
          >
            <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
              <path
                d="M8 3h8l-1 6H9L8 3zM9 9h6v4l-1.5 8h-3L9 13V9z"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.75"
                strokeLinejoin="round"
              />
            </svg>
          </button>
        )}
      </div>
      <div className="scanner-status">
        {error ? (
          <ErrorMsg>{error}</ErrorMsg>
        ) : (
          !missing && (
            <p role="status">
              {read ? t('barcodeScanner.lookingItUp') : t('barcodeScanner.lineTheBarcodeUpInside')}
            </p>
          )
        )}
      </div>
      {!read && (
        <div className="scanner-bottom">
          {/* Like a phone's camera app: Auto, 0.5×, 1×, Zoom (cameras.js) */}
          {cameras.length > 1 && (
            <div className="lens-picker" role="group" aria-label={t('barcodeScanner.camera')}>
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
          <button className="pill-btn scanner-type" type="button" onClick={onClose}>
            {t('barcodeScanner.typeItInInstead')}
          </button>
        </div>
      )}
      {missing && (
        <div className="scanner-panel">
          <h2>{t('barcodeScanner.noMatchForThisBarcode')}</h2>
          <p>{t('barcodeScanner.barcodeIsntInTheFood', { missing })}</p>
          <div className="sheet-actions">
            <button className="pill-btn" type="button" onClick={scanAgain}>
              {t('barcodeScanner.scanAgain')}
            </button>
            <button className="pill-btn filled" type="button" onClick={onClose}>
              {t('barcodeScanner.typeItIn')}
            </button>
          </div>
        </div>
      )}
    </dialog>
  );
}
