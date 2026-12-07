import { Capacitor } from '@capacitor/core';

// Saves text or a Blob as a file on the member's device. The phone apps' web views ignore
// <a download>, so there it opens the share sheet instead (Save to Files, Photos, AirDrop, Mail...)
export default async function saveFile(name, type, data) {
  const file = new File([data], name, { type });
  if (Capacitor.isNativePlatform() && navigator.canShare?.({ files: [file] })) {
    // Closing the share sheet rejects with AbortError: the member changed their mind, not a failure
    await navigator.share({ files: [file] }).catch((err) => {
      if (err.name !== 'AbortError') throw err;
    });
    return;
  }
  const link = document.createElement('a');
  link.href = URL.createObjectURL(file);
  link.download = name;
  link.click();
}
