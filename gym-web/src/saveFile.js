import { Capacitor } from '@capacitor/core';
import { onTouch } from './usePhone';

// Saves text or a Blob as a file on the member's device. The phone apps' web views ignore
// <a download>, so there it opens the share sheet instead (Save to Files, Photos, AirDrop, Mail...).
// `share`: the sheet in a phone's browser too, for a picture made to be sent
export default async function saveFile(name, type, data, share) {
  const file = new File([data], name, { type });
  const sheet = Capacitor.isNativePlatform() || (share && onTouch());
  if (sheet && navigator.canShare?.({ files: [file] })) {
    try {
      return await navigator.share({ files: [file] });
    } catch (err) {
      // They closed the sheet: a change of mind, not a failure
      if (err.name === 'AbortError') return;
      // A browser only opens it soon after the tap, and a slow phone can take longer than that over
      // the picture: it's downloaded instead
      if (err.name !== 'NotAllowedError' || Capacitor.isNativePlatform()) throw err;
    }
  }
  const link = document.createElement('a');
  link.href = URL.createObjectURL(file);
  link.download = name;
  link.click();
}
