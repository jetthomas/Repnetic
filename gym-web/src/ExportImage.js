import saveFile from './saveFile';
import { t } from './text.js';

// Turns the share card's DOM node into a PNG 1080 px wide and saves it: the share sheet in the phone
// apps, a download on the web, or with `share` the sheet on a phone's browser too (saveFile.js)
export async function exportCardImage(node, { name, share }) {
  // Loaded on the first export, not with the app: most visits never export
  const { toBlob } = await import('html-to-image');
  // Archivo is a web font: wait for it, or the image can fall back to the system font
  if (document.fonts?.ready) await document.fonts.ready;
  // The logo has to be decoded first, or Safari can export it blank
  await Promise.all([...node.querySelectorAll('img')].map((img) => img.decode().catch(() => {})));

  const blob = await toBlob(node, {
    pixelRatio: 1080 / node.offsetWidth,
    // Every style but corner-*-shape: Safari writes those and border-radius as one `corner`
    // shorthand it can't read back, and the cards lose their rounded corners
    includeStyleProperties: [...getComputedStyle(document.documentElement)].filter(
      (p) => !p.startsWith('corner'),
    ),
  });
  // null when the browser can't make a canvas that big
  if (!blob) throw new Error(t('exportImage.couldntMakeTheImageTry'));

  const safe = (name || 'workout')
    .replace(/[^\w-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .toLowerCase();
  await saveFile(`${safe || 'workout'}.png`, 'image/png', blob, share);
}
