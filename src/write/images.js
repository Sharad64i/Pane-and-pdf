// Image validation and re-encoding (all in the browser, nothing is uploaded).
export const ACCEPT = 'image/png,image/jpeg,image/webp,image/gif';
const TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'];
const MAX_MB = 15;

const decode = (src) => new Promise((res, rej) => { const im = new Image(); im.onload = () => res(im); im.onerror = () => rej(new Error('That image could not be read.')); im.src = src; });
const readAsDataUrl = (file) => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = () => rej(new Error(`"${file.name}" could not be read.`)); r.readAsDataURL(file); });

function draw(im, w, h, { rotate = 0, crop = null, jpeg = false } = {}) {
  const sw = crop ? im.naturalWidth * (1 - crop.left - crop.right) : im.naturalWidth, sh = crop ? im.naturalHeight * (1 - crop.top - crop.bottom) : im.naturalHeight;
  const sx = crop ? im.naturalWidth * crop.left : 0, sy = crop ? im.naturalHeight * crop.top : 0;
  const turned = rotate % 180 !== 0;
  const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(turned ? h : w)); c.height = Math.max(1, Math.round(turned ? w : h));
  const ctx = c.getContext('2d');
  if (jpeg) { ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height); }
  ctx.translate(c.width / 2, c.height / 2); ctx.rotate((rotate * Math.PI) / 180);
  ctx.drawImage(im, sx, sy, sw, sh, -w / 2, -h / 2, w, h);
  const out = { src: c.toDataURL(jpeg ? 'image/jpeg' : 'image/png', 0.9), ratio: c.height / c.width, width: c.width };
  c.width = 0;
  return out;
}

/** Validates a picked/dropped/pasted file and returns { src, ratio, width } (downscaled to at most `max` px). */
export async function readImageFile(file, max = 2000) {
  if (!TYPES.includes(file.type)) throw new Error(`"${file.name || 'This file'}" is not a supported image (use PNG, JPEG, WebP or GIF).`);
  if (file.size > MAX_MB * 1048576) throw new Error(`"${file.name}" is larger than ${MAX_MB} MB.`);
  const im = await decode(await readAsDataUrl(file));
  const k = Math.min(1, max / Math.max(im.naturalWidth, im.naturalHeight));
  return draw(im, im.naturalWidth * k, im.naturalHeight * k, { jpeg: file.type === 'image/jpeg' });
}
export async function rotateImage(src, degrees) {
  const im = await decode(src);
  return draw(im, im.naturalWidth, im.naturalHeight, { rotate: degrees, jpeg: /^data:image\/jpe?g/i.test(src) });
}
/** crop: fractions 0..1 removed from each side. */
export async function cropImage(src, crop) {
  const im = await decode(src);
  const w = im.naturalWidth * (1 - crop.left - crop.right), h = im.naturalHeight * (1 - crop.top - crop.bottom);
  return draw(im, w, h, { crop, jpeg: /^data:image\/jpe?g/i.test(src) });
}
