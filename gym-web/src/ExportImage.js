import { toBlob, toJpeg } from 'html-to-image';

// Turns the card's DOM node into an image file and downloads it.
// format: 'png' | 'jpg'. pixelRatio 1 gives exactly 1080 px wide; 2 gives a sharper 2160 px one.
async function render(node, format, pixelRatio) {
  // System fonts only, but this costs nothing and guards against a custom font being added later
  if (document.fonts?.ready) await document.fonts.ready;
  // The logo has to be decoded first, or Safari can export it blank
  await Promise.all([...node.querySelectorAll('img')].map((img) => img.decode().catch(() => {})));

  if (format === 'jpg') {
    const dataUrl = await toJpeg(node, { quality: 0.92, pixelRatio, backgroundColor: '#ffffff' });
    return (await fetch(dataUrl)).blob();
  }
  return toBlob(node, { pixelRatio });
}

export async function exportWorkoutImage(node, { name, format = 'png', pixelRatio = 1.6 } = {}) {
  const safe = (name || 'workout')
    .replace(/[^\w-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .toLowerCase();
  const filename = `${safe || 'workout'}.${format}`;
  const blob = await render(node, format, pixelRatio);

  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
