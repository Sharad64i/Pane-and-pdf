// Main-thread side of PDF export: sanitises text, prepares images for the chosen quality, then hands the
// structured document to the worker (src/services/pdf/writeLayout.js).
import { sanitizeDoc } from './textSafe';
import { paginationKey } from './extensions';
import { pdfOps } from '../services/pdf/engine';

export const QUALITY = {
  standard: { label: 'Standard', hint: 'Balanced size and quality', max: 1800, jpeg: 0.85, flatten: false },
  high: { label: 'High quality', hint: 'Largest images, best for print', max: 3200, jpeg: 0.95, flatten: false },
  compressed: { label: 'Compressed', hint: 'Smallest file, images re-encoded as JPEG', max: 1000, jpeg: 0.6, flatten: true },
};

function loadImage(src) {
  return new Promise((res, rej) => { const im = new Image(); im.onload = () => res(im); im.onerror = () => rej(new Error('An image in the document could not be read.')); im.src = src; });
}
async function encodeImage(src, q, bg) {
  const im = await loadImage(src);
  const k = Math.min(1, q.max / Math.max(im.naturalWidth, im.naturalHeight));
  const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(im.naturalWidth * k)); c.height = Math.max(1, Math.round(im.naturalHeight * k));
  const ctx = c.getContext('2d');
  const jpeg = q.flatten || /^data:image\/jpe?g/i.test(src);
  if (jpeg) { ctx.fillStyle = bg || '#ffffff'; ctx.fillRect(0, 0, c.width, c.height); }
  ctx.drawImage(im, 0, 0, c.width, c.height);
  const blob = await new Promise((r) => c.toBlob(r, jpeg ? 'image/jpeg' : 'image/png', q.jpeg));
  c.width = 0;
  if (!blob) throw new Error('An image could not be prepared for export.');
  return { buffer: await blob.arrayBuffer(), type: jpeg ? 'jpg' : 'png' };
}

/** Returns { blob, replaced } where replaced counts characters the built-in fonts cannot draw. */
export async function exportDocPdf(editor, settings, { quality = 'standard', title = '' } = {}, onProgress) {
  const q = QUALITY[quality] || QUALITY.standard;
  const { doc, replaced } = sanitizeDoc(editor.getJSON());
  const images = [];
  const walk = async (n) => {
    if (n.type === 'image') { images.push(await encodeImage(n.attrs.src, q, settings.background)); n.attrs = { ...n.attrs, __i: images.length - 1 }; }
    for (const c of n.content || []) await walk(c);
  };
  await walk(doc);
  const pageMap = paginationKey.getState(editor.state)?.pageMap || {};
  const blob = await pdfOps.writeDoc({ doc, images, settings, pageMap, title }, { onProgress: (v) => onProgress?.(0.1 + v * 0.9) });
  return { blob, replaced };
}
