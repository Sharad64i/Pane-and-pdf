// Page geometry shared by the editor (CSS px) and the PDF exporter (pt).
export const PX = 4 / 3;            // CSS px per pt
export const MM_PT = 72 / 25.4;     // pt per mm
export const PAGE_GAP_PX = 24;      // visual gap between pages in the editor

export const PAGE_SIZES = {
  a4: { label: 'A4', w: 210, h: 297 },
  a3: { label: 'A3', w: 297, h: 420 },
  letter: { label: 'US Letter', w: 215.9, h: 279.4 },
  legal: { label: 'US Legal', w: 215.9, h: 355.6 },
  custom: { label: 'Custom', w: 210, h: 297 },
};

export const DEFAULT_SETTINGS = {
  size: 'a4', orientation: 'portrait', customW: 210, customH: 297,
  margins: { top: 25.4, bottom: 25.4, left: 25.4, right: 25.4 }, // mm
  background: '#ffffff',
  border: { on: false, color: '#6b7280', width: 1 },
  header: { text: '', align: 'center' },
  footer: { text: '', align: 'center' },
  numbering: { on: false, position: 'bottom-center', format: 'page-of' },
};

export const EMPTY_DOC = { type: 'doc', content: [{ type: 'paragraph' }] };

export const mergeSettings = (s = {}) => ({
  ...DEFAULT_SETTINGS, ...s,
  margins: { ...DEFAULT_SETTINGS.margins, ...(s.margins || {}) },
  border: { ...DEFAULT_SETTINGS.border, ...(s.border || {}) },
  header: { ...DEFAULT_SETTINGS.header, ...(s.header || {}) },
  footer: { ...DEFAULT_SETTINGS.footer, ...(s.footer || {}) },
  numbering: { ...DEFAULT_SETTINGS.numbering, ...(s.numbering || {}) },
});

const clamp = (v, lo, hi, d) => { const n = Number(v); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d; };

/** All derived dimensions. Margins are clamped so the writable area is never smaller than 40 mm. */
export function pageDims(settings) {
  const s = mergeSettings(settings);
  let w = s.size === 'custom' ? clamp(s.customW, 50, 1000, 210) : PAGE_SIZES[s.size]?.w ?? 210;
  let h = s.size === 'custom' ? clamp(s.customH, 50, 1500, 297) : PAGE_SIZES[s.size]?.h ?? 297;
  if (s.orientation === 'landscape' && w < h) [w, h] = [h, w];
  if (s.orientation === 'portrait' && w > h && s.size !== 'custom') [w, h] = [h, w];
  const m = s.margins;
  let top = clamp(m.top, 0, h - 60, 25.4), bottom = clamp(m.bottom, 0, h - 60 - top, 25.4);
  let left = clamp(m.left, 0, w - 60, 25.4), right = clamp(m.right, 0, w - 60 - left, 25.4);
  const pt = (mm) => mm * MM_PT;
  return {
    wMm: w, hMm: h, wPt: pt(w), hPt: pt(h), wPx: pt(w) * PX, hPx: pt(h) * PX,
    mt: pt(top), mb: pt(bottom), ml: pt(left), mr: pt(right),
    contentWPt: pt(w - left - right), contentHPt: pt(h - top - bottom),
  };
}

export const countWords = (text = '') => text.trim().split(/\s+/).filter(Boolean).length;

/** Header, footer and page-number text with the baseline (pt from the page bottom) where each is drawn. Used by the editor and the PDF. */
export function hfItems(settings, d, n, total) {
  const s = mergeSettings(settings);
  const fill = (t) => (t || '').replace(/\{page\}/gi, String(n)).replace(/\{pages\}/gi, String(total));
  const hText = fill(s.header.text), fText = fill(s.footer.text);
  const hdrBase = d.hPt - Math.max(14, d.mt / 2 + 3), ftrBase = Math.max(12, d.mb / 2 - 3);
  const [v, h] = s.numbering.position.split('-');
  const out = [];
  if (hText.trim()) out.push({ text: hText, align: s.header.align, y: hdrBase });
  if (fText.trim()) out.push({ text: fText, align: s.footer.align, y: ftrBase + (s.numbering.on && v === 'bottom' ? 12 : 0) });
  if (s.numbering.on) {
    const label = s.numbering.format === 'n' ? `${n}` : s.numbering.format === 'page' ? `Page ${n}` : `Page ${n} of ${total}`;
    out.push({ text: label, align: h, y: v === 'top' ? hdrBase - (hText.trim() && h === s.header.align ? 12 : 0) : ftrBase });
  }
  return out;
}
