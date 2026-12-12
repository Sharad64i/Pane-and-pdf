// Runs all pdf-lib work off the main thread. No network access is used here.
import { PDFDocument, StandardFonts, rgb, degrees, pushGraphicsState, popGraphicsState, translate, rotateDegrees, scale as pdfScale } from 'pdf-lib';
import fontkit from '@pdf-lib/fontkit';
import { buildWritePdf } from '../services/pdf/writeLayout';

const FONT_URLS = {
  sans: {
    normal: new URL('../assets/fonts/NotoSans-Regular.ttf', import.meta.url),
    bold: new URL('../assets/fonts/NotoSans-Bold.ttf', import.meta.url),
    italic: new URL('../assets/fonts/NotoSans-Italic.ttf', import.meta.url),
    boldItalic: new URL('../assets/fonts/NotoSans-BoldItalic.ttf', import.meta.url),
  },
};
const unicodeFontCache = new Map();
let fontkitRegisteredFor = null;
async function getUnicodeFont(doc, family = 'sans', bold = false, italic = false) {
  const key = `${family}|${bold}|${italic}`;
  if (unicodeFontCache.has(key)) return unicodeFontCache.get(key);
  if (fontkitRegisteredFor !== doc) { doc.registerFontkit(fontkit); fontkitRegisteredFor = doc; }
  const fam = FONT_URLS[family] || FONT_URLS.sans;
  const url = (bold && italic) ? fam.boldItalic : bold ? fam.bold : italic ? fam.italic : fam.normal;
  const bytes = await fetch(url).then((r) => { if (!r.ok) throw new Error('Could not load font for export.'); return r.arrayBuffer(); });
  const font = await doc.embedFont(bytes, { subset: true });
  unicodeFontCache.set(key, font);
  return font;
}
function clearUnicodeFontCache() { unicodeFontCache.clear(); fontkitRegisteredFor = null; }

function decodeEntities(s) {
  return String(s || '').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'");
}
function parseInlineHtml(html) {
  const runs = [];
  let bold = 0, italic = 0;
  const src = String(html || '');
  let i = 0;
  const pushText = (t) => { const text = decodeEntities(t).replace(/[\s]+/g, ' '); if (text) runs.push({ text, bold: bold > 0, italic: italic > 0 }); };
  while (i < src.length) {
    if (src[i] === '<') {
      const end = src.indexOf('>', i);
      if (end < 0) { pushText(src.slice(i)); break; }
      const tag = src.slice(i + 1, end).trim().toLowerCase();
      if (/^br\s*\/?$/.test(tag)) runs.push({ br: true, bold: bold > 0, italic: italic > 0 });
      else if (/^(strong|b)$/.test(tag)) bold++;
      else if (/^\/(strong|b)$/.test(tag)) bold = Math.max(0, bold - 1);
      else if (/^(em|i)$/.test(tag)) italic++;
      else if (/^\/(em|i)$/.test(tag)) italic = Math.max(0, italic - 1);
      i = end + 1;
    } else {
      const next = src.indexOf('<', i);
      const chunk = next < 0 ? src.slice(i) : src.slice(i, next);
      pushText(chunk);
      i = next < 0 ? src.length : next;
    }
  }
  return runs;
}

function parseBlockHtml(html) {
  const out = [];
  const src = String(html || '').replace(/\r\n?/g, '\n');
  const re = /<(h[1-3]|p|ul|ol)\b[^>]*>([\s\S]*?)<\/\1>/gi;
  let m;
  while ((m = re.exec(src))) {
    const tag = m[1].toLowerCase();
    const inner = m[2];
    if (tag === 'ul' || tag === 'ol') {
      const liRe = /<li\b[^>]*>([\s\S]*?)<\/li>/gi;
      let li; let idx = 1;
      while ((li = liRe.exec(inner))) {
        out.push({ type: tag === 'ol' ? 'ol-li' : 'li', runs: parseInlineHtml(li[1]), index: idx++ });
      }
    } else {
      out.push({ type: tag, runs: parseInlineHtml(inner) });
    }
  }
  if (!out.length) {
    const text = decodeEntities(src.replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, ''));
    text.split('\n').forEach((line) => out.push({ type: 'p', runs: [{ text: line, bold: false, italic: false }] }));
  }
  return out;
}

async function drawTextBlock(page, doc, it, map, dispW, dispH) {
  const toHexColor = (h = '#000000') => { const n = parseInt(String(h).slice(1), 16); return rgb(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255); };
  const blocks = parseBlockHtml(it.html || '');
  const style = it.style || {};
  const baseFontSize = Number(style.fontSize) || 16;
  const lineHeight = Number(style.lineHeight) || 1.35;
  const color = toHexColor(style.color || '#111827');
  const align = style.align || 'left';
  const fontFamily = style.fontFamily || 'sans';
  const padding = Number(style.padding ?? 8);
  const scale = Number(it.scale) || 1;
  const rot = Number(it.rotation) || 0;

  // Layout in displayed-page point units at base size.
  const baseW = (Number(it.baseW) || 0.2) * dispW;
  const contentW = Math.max(10, baseW - padding * 2);
  const lines = []; // {parts:[{text,font,size,width}], y, h, indent, marker}

  const pushWrapped = async (runs, fontSize, weightBold, indent, markerText, marginBottom) => {
    const size = fontSize;
    const lh = size * lineHeight;
    // build tokens
    const tokens = [];
    for (const r of (runs && runs.length ? runs : [{ text: '', bold: false, italic: false }])) {
      if (r.br) { tokens.push({ br: true }); continue; }
      const txt = String(r.text || '');
      if (!txt) continue;
      const bold = !!r.bold || weightBold;
      const italic = !!r.italic || baseItalic;
      const font = await getUnicodeFont(doc, fontFamily, bold, italic);
      const parts = txt.split(/(\s+)/);
      for (const p of parts) {
        if (!p) continue;
        if (/^\s+$/.test(p)) tokens.push({ space: true, text: ' ', font, size, width: font.widthOfTextAtSize(' ', size) });
        else tokens.push({ text: p, font, size, width: font.widthOfTextAtSize(p, size) });
      }
    }
    if (!tokens.length) tokens.push({ text: '', font: await getUnicodeFont(doc, fontFamily, weightBold, false), size, width: 0 });

    let line = [];
    let lineW = 0;
    const maxW = Math.max(10, contentW - indent);
    const flush = () => {
      // trim trailing spaces
      while (line.length && line[line.length - 1].space) { lineW -= line.pop().width; }
      lines.push({ parts: line, width: lineW, size, lh, indent, marker: markerText });
      markerText = null;
      line = []; lineW = 0;
    };
    for (const t of tokens) {
      if (t.br) { flush(); continue; }
      const w = t.width;
      if (!t.space && lineW + w > maxW && line.length) flush();
      if (t.space && lineW === 0) continue;
      line.push(t); lineW += w;
    }
    flush();
    if (lines.length) lines[lines.length - 1].mb = (marginBottom || 0);
  };

  const baseBold = (style.fontWeight || 400) >= 700;
  const baseItalic = style.fontStyle === 'italic';
  // For export we use the embedded Unicode font (Noto Sans) to support characters like ≠ and →.
  // (Style fontFamily is reflected on screen; export uses Unicode-safe font.)
  for (const b of blocks) {
    if (b.type === 'h1') await pushWrapped(b.runs, baseFontSize * 1.6, true, 0, null, baseFontSize * 0.35);
    else if (b.type === 'h2') await pushWrapped(b.runs, baseFontSize * 1.3, true, 0, null, baseFontSize * 0.35);
    else if (b.type === 'h3') await pushWrapped(b.runs, baseFontSize * 1.1, true, 0, null, baseFontSize * 0.35);
    else if (b.type === 'li') await pushWrapped(b.runs, baseFontSize, baseBold, baseFontSize * 1.2, '•', baseFontSize * 0.15);
    else if (b.type === 'ol-li') await pushWrapped(b.runs, baseFontSize, baseBold, baseFontSize * 1.4, `${b.index}.`, baseFontSize * 0.15);
    else await pushWrapped(b.runs, baseFontSize, baseBold, 0, null, baseFontSize * 0.35);
  }

  // Draw lines
  const cx = (Number(it.x) || 0) * dispW + ((Number(it.w) || 0) * dispW) / 2;
  const cy = (Number(it.y) || 0) * dispH + ((Number(it.h) || 0) * dispH) / 2;
  let yCursor = padding;
  for (const ln of lines) {
    const lh = ln.lh;
    const yTop = yCursor;
    const baselineFromTop = yTop + ln.size * 0.82; // approx baseline
    let xStart = padding + (ln.indent || 0);
    const avail = contentW - (ln.indent || 0);
    if (align === 'center') xStart = padding + (ln.indent || 0) + Math.max(0, (avail - ln.width) / 2);
    else if (align === 'right') xStart = padding + (ln.indent || 0) + Math.max(0, (avail - ln.width));

    const drawOne = async (text, font, size, xLocal, yLocal) => {
      if (!text) return;
      // local coords in base block space (top-left origin)
      const sx = xLocal * scale;
      const sy = yLocal * scale;
      const sSize = size * scale;
      // rotate around block center in displayed space
      const bx = (Number(it.x) || 0) * dispW + sx;
      const by = (Number(it.y) || 0) * dispH + sy;
      const rad = (rot * Math.PI) / 180;
      const cos = Math.cos(rad), sin = Math.sin(rad);
      const dx = bx - cx, dy = by - cy;
      const rx = cx + dx * cos - dy * sin;
      const ry = cy + dx * sin + dy * cos;
      // map displayed point to PDF point (handles page rotation)
      const u = rx / dispW;
      const v = ry / dispH;
      const q = map(u, v);
      const pageRot = page.getRotation().angle % 360;
      const totalRot = pageRot - rot;
      // adjust for baseline: map gives point at top-left of text baseline position? we pass baseline position
      page.drawText(text, { x: q.x, y: q.y, size: sSize, font, color, rotate: degrees(totalRot) });
    };

    // marker
    if (ln.marker) {
      const mFont = await getUnicodeFont(doc, fontFamily, false, false);
      const mW = mFont.widthOfTextAtSize(ln.marker, ln.size);
      const mx = padding + (ln.indent || 0) - mW - (ln.size * 0.3);
      await drawOne(ln.marker, mFont, ln.size, Math.max(0, mx), baselineFromTop);
    }

    let xCursor = xStart;
    for (const part of ln.parts) {
      if (part.space) { xCursor += part.width; continue; }
      await drawOne(part.text, part.font, part.size, xCursor, baselineFromTop);
      xCursor += part.width;
    }
    yCursor += lh + (ln.mb || 0);
  }
}

const FONTS = {
  sans: ['Helvetica', 'HelveticaBold', 'HelveticaOblique', 'HelveticaBoldOblique'],
  serif: ['TimesRoman', 'TimesRomanBold', 'TimesRomanItalic', 'TimesRomanBoldItalic'],
  mono: ['Courier', 'CourierBold', 'CourierOblique', 'CourierBoldOblique'],
};
const progress = (id, value) => self.postMessage({ id, type: 'progress', value });

async function load(buffer) {
  try { return await PDFDocument.load(buffer, { updateMetadata: false }); }
  catch (e) { throw new Error(/encrypt/i.test(e.message) ? 'This PDF is password protected.' : 'This file is corrupted or not a valid PDF.'); }
}
const hex = (h = '#000000') => { const n = parseInt(h.slice(1), 16); return rgb(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255); };

const tasks = {
  async merge({ buffers }, p) {
    const out = await PDFDocument.create();
    for (const [i, buf] of buffers.entries()) {
      const src = await load(buf);
      (await out.copyPages(src, src.getPageIndices())).forEach((pg) => out.addPage(pg));
      p((i + 1) / buffers.length);
    }
    return out.save();
  },

  async split({ buffer, groups }, p) {
    const src = await load(buffer); const results = [];
    for (const [i, idx] of groups.entries()) {
      const doc = await PDFDocument.create();
      (await doc.copyPages(src, idx)).forEach((pg) => doc.addPage(pg));
      results.push(await doc.save()); p((i + 1) / groups.length);
    }
    return results;
  },

  async organize({ buffer, pages }, p) {
    const src = await load(buffer); const out = await PDFDocument.create();
    const firsts = [...new Set(pages.map((x) => x.index))];
    const batch = await out.copyPages(src, firsts);
    const byIndex = new Map(firsts.map((v, i) => [v, batch[i]])); const used = new Set();
    for (const [i, spec] of pages.entries()) {
      let page;
      if (!used.has(spec.index)) { page = byIndex.get(spec.index); used.add(spec.index); }
      else [page] = await out.copyPages(src, [spec.index]); // duplicates need an independent copy
      if (spec.rotate) page.setRotation(degrees((page.getRotation().angle + spec.rotate + 360) % 360));
      out.addPage(page); p((i + 1) / pages.length);
    }
    return out.save();
  },

  async imagesToPdf({ images, mode }, p) {
    const out = await PDFDocument.create();
    for (const [i, im] of images.entries()) {
      const img = im.type === 'png' ? await out.embedPng(im.buffer) : await out.embedJpg(im.buffer);
      let pw, ph, x = 0, y = 0, w, h;
      if (mode === 'exact') { pw = im.pageWidth; ph = im.pageHeight; w = pw; h = ph; }
      else if (mode === 'fit') { const k = Math.min(1, 1190 / Math.max(img.width, img.height)); pw = w = img.width * k; ph = h = img.height * k; }
      else { // A4, image contained with a margin, orientation follows the image
        const land = img.width > img.height; pw = land ? 841.89 : 595.28; ph = land ? 595.28 : 841.89;
        const m = 24, k = Math.min((pw - 2 * m) / img.width, (ph - 2 * m) / img.height);
        w = img.width * k; h = img.height * k; x = (pw - w) / 2; y = (ph - h) / 2;
      }
      out.addPage([pw, ph]).drawImage(img, { x, y, width: w, height: h });
      p((i + 1) / images.length);
    }
    return out.save();
  },

  // items use coordinates normalised 0..1 from the TOP-LEFT of the page as displayed (after rotation).
  // types: text | edit (cover original text + draw replacement) | rect | highlight | ink
  async annotate({ buffer, items }, p) {
    const doc = await load(buffer); const pages = doc.getPages(); const cache = new Map();
    clearUnicodeFontCache();
    const getFont = async (it) => {
      const key = `${it.family || 'sans'}|${!!it.bold}|${!!it.italic}`;
      if (!cache.has(key)) {
        const names = FONTS[it.family] || FONTS.sans;
        cache.set(key, await doc.embedFont(StandardFonts[names[it.bold ? (it.italic ? 3 : 1) : (it.italic ? 2 : 0)]]));
      }
      return cache.get(key);
    };
    for (const [n, it] of items.entries()) {
      const page = pages[it.page]; if (!page) continue;
      const { width: W, height: H } = page.getSize(); const r = page.getRotation().angle % 360;
      const map = (u, v) => (r === 90 ? { x: v * W, y: u * H } : r === 180 ? { x: W - u * W, y: v * H } : r === 270 ? { x: W - v * W, y: H - u * H } : { x: u * W, y: H - v * H });
      const dispW = r % 180 ? H : W;
      const rect = (x, y, w, h) => { const a = map(x, y), b = map(x + w, y + h); return { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), width: Math.abs(a.x - b.x), height: Math.abs(a.y - b.y) }; };
      const write = async (u, v) => { const q = map(u, v); page.drawText(it.text, { x: q.x, y: q.y, size: it.size, font: await getFont(it), color: hex(it.color), rotate: degrees(r) }); };
      try {
        if (it.type === 'text' && it.text) await write(it.x, it.y);
        else if (it.type === 'edit') {
          page.drawRectangle({ ...rect(it.x, it.y, it.w, it.h), color: hex(it.bg) }); // hides the original text
          if (it.text) {
            const tw = (await getFont(it)).widthOfTextAtSize(it.text, it.size) / dispW;
            const u = it.align === 'center' ? it.x + (it.w - tw) / 2 : it.align === 'right' ? it.x + it.w - tw : it.x;
            await write(u, it.by);
          }
        } else if (it.type === 'textBlock') {
          const dispH = r % 180 ? W : H;
          await drawTextBlock(page, doc, it, map, dispW, dispH);
        } else if (it.type === 'highlight') page.drawRectangle({ ...rect(it.x, it.y, it.w, it.h), color: hex(it.color), opacity: 0.35 });
        else if (it.type === 'rect') page.drawRectangle({ ...rect(it.x, it.y, it.w, it.h), borderColor: hex(it.color), borderWidth: 1.5 });
        else if (it.type === 'ink') {
          for (let i = 1; i < it.points.length; i++) page.drawLine({ start: map(...it.points[i - 1]), end: map(...it.points[i]), thickness: 1.8, color: hex(it.color) });
        }
      } catch (e) {
        throw new Error(/WinAnsi|encode/i.test(e.message) ? `"${(it.text || '').slice(0, 30)}" has characters the built-in fonts can't draw (Latin letters, digits and common punctuation only).` : e.message);
      }
      p((n + 1) / items.length);
    }
    return doc.save();
  },

  // payload comes from src/write/exportPdf.js
  async write(payload, p) { return buildWritePdf(payload, p); },

  async optimize({ buffer }, p) {
    const doc = await load(buffer); p(0.5);
    return doc.save({ useObjectStreams: true });
  },
};

self.onmessage = async ({ data: { id, task, payload } }) => {
  try {
    const result = await tasks[task](payload, (v) => progress(id, v));
    const transfer = Array.isArray(result) ? result.map((r) => r.buffer) : [result.buffer];
    self.postMessage({ id, type: 'done', result }, transfer);
  } catch (e) {
    self.postMessage({ id, type: 'error', message: e?.message || 'Processing failed.' });
  }
};
