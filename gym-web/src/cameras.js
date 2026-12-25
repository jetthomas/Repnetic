import { t } from './text.js';

// Which cameras the barcode scanner offers. A phone lists every lens and also the "virtual" cameras
// that combine them: an iPhone Pro lists 8 (Front, Front TrueDepth, Back, Ultra Wide, Telephoto,
// Dual, Dual Wide, Triple), so the picker keeps one entry per back lens.
// shortcut: reads English labels; a phone in another language lists every camera (front too),
// so add that language's words here if members find the list too long

export function cameraType(label = '') {
  if (/macro|fish.?eye/i.test(label)) return 'Macro';
  if (/front|user|selfie/i.test(label)) return 'Front';
  if (/ultra.?wide/i.test(label)) return 'Ultrawide';
  if (/telephoto|zoom/i.test(label)) return 'Telephoto';
  if (/triple|dual/i.test(label)) return 'Combined';
  if (/back|rear|environment/i.test(label)) return 'Main';
  return 'Unknown';
}

// `devices` as enumerateDevices() gives them; `openId` is the camera showing now. It's always kept,
// even when the rules above would hide it, so the picker never names a different camera
export function scannerCameras(devices, openId) {
  // Some browsers list a camera twice
  const unique = [
    ...new Map(
      devices.filter((d) => d.kind === 'videoinput' && d.deviceId).map((d) => [d.deviceId, d]),
    ).values(),
  ];
  const rear = unique.filter((c) => !['Front', 'Macro'].includes(cameraType(c.label)));
  // The single lenses when the phone lists them, else the combined ones are all there is
  const single = rear.filter((c) => cameraType(c.label) !== 'Combined');
  const list = single.length ? single : rear;
  const open = unique.find((c) => c.deviceId === openId);
  return open && !list.includes(open) ? [open, ...list] : list;
}

// The lens buttons: what each says and their order, as a phone's camera app shows them. Numbered
// instead when the labels don't tell the lenses apart (most Android phones, laptops). Combined is the
// iPhone's own camera that switches lens by itself, so it says Auto
const LENSES = ['Combined', 'Ultrawide', 'Main', 'Telephoto'];
const LENS_TEXT = {
  Combined: t('cameras.auto'),
  Ultrawide: '0.5×',
  Main: '1×',
  Telephoto: t('cameras.zoom'),
};

export function lensButtons(cameras) {
  const types = cameras.map((c) => cameraType(c.label));
  const named = types.every((t) => LENS_TEXT[t]) && new Set(types).size === types.length;
  const buttons = cameras.map((c, i) => ({
    deviceId: c.deviceId,
    label: c.label || t('cameras.camera', { number: i + 1 }),
    text: named ? LENS_TEXT[types[i]] : String(i + 1),
    order: named ? LENSES.indexOf(types[i]) : i,
  }));
  return buttons.sort((a, b) => a.order - b.order);
}
