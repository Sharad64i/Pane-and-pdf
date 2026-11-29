// Lays out a Tiptap JSON document into a PDF with real, selectable text (pdf-lib). Pure module: runs in the PDF worker.
// Spacing rules mirror src/styles/write.css (padding-based, no margin collapsing) so the editor and the PDF match.
// Page breaks follow the editor: `pageMap` says which editor page each unit (block / table row / list item) landed on.
import { PDFDocument, StandardFonts, rgb, PDFString, setCharacterSpacing } from 'pdf-lib';
import { hfItems, pageDims } from '../../write/pageSettings';

const FACES = {
  sans: ['Helvetica', 'HelveticaBold', 'HelveticaOblique', 'HelveticaBoldOblique'],
  serif: ['TimesRoman', 'TimesRomanBold', 'TimesRomanItalic', 'TimesRomanBoldItalic'],
  mono: ['Courier', 'CourierBold', 'CourierOblique', 'CourierBoldOblique'],
};
const SPEC = { 0: { size: 11, before: 0, after: 8 }, 1: { size: 22, before: 16, after: 6 }, 2: { size: 17, before: 14, after: 5 }, 3: { size: 14, before: 12, after: 4 }, 4: { size: 12, before: 10, after: 3 } };
const LIST_INDENT = 22, QUOTE_INDENT = 24, CELL_PAD = 4, ROW_BORDER = 0.75, LIST_AFTER = 8, TABLE_AFTER = 8, LINK = '#1a56db';
const baselineOff = (size, L) => size * (L / 2 + 0.3465); // where CSS puts the baseline inside a line box

const hexRgb = (h = '#000000') => {
  let s = String(h).replace('#', ''); if (s.length === 3) s = [...s].map((c) => c + c).join('');
  const n = parseInt(s, 16) || 0;
  return rgb(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255);
};

export async function buildWritePdf({ doc: json, images = [], settings, pageMap = {}, title = '' }, onProgress = () => {}) {
  const d = pageDims(settings);
  const W = d.wPt, H = d.hPt, top = H - d.mt, bottom = d.mb;
  const pdf = await PDFDocument.create();
  if (title) pdf.setTitle(title);
  pdf.setCreator('Pāne&PDF'); pdf.setProducer('Pāne&PDF');

  const fontCache = new Map();
  const getFont = async (family = 'sans', bold = false, italic = false) => {
    const names = FACES[family] || FACES.sans, name = names[bold ? (italic ? 3 : 1) : (italic ? 2 : 0)];
    if (!fontCache.has(name)) fontCache.set(name, await pdf.embedFont(StandardFonts[name]));
    return fontCache.get(name);
  };
  const imgCache = new Map();
  const getImage = async (i) => {
    if (!imgCache.has(i)) { const im = images[i]; imgCache.set(i, im ? (im.type === 'png' ? await pdf.embedPng(im.buffer) : await pdf.embedJpg(im.buffer)) : null); }
    return imgCache.get(i);
  };

  // ------------------------------------------------------------ inline text
  function runsOf(content, base) {
    const runs = [];
    for (const n of content || []) {
      if (n.type === 'hardBreak') { runs.push({ ...base, t: '\n' }); continue; }
      if (n.type !== 'text' || !n.text) continue;
      const st = { ...base };
      for (const m of n.marks || []) {
        const a = m.attrs || {};
        if (m.type === 'bold') st.b = true;
        else if (m.type === 'italic') st.i = true;
        else if (m.type === 'underline') st.u = true;
        else if (m.type === 'strike') st.s = true;
        else if (m.type === 'code') st.f = 'mono';
        else if (m.type === 'highlight') st.hl = a.color || '#fff59d';
        else if (m.type === 'superscript') st.sup = true;
        else if (m.type === 'subscript') st.sub = true;
        else if (m.type === 'link') { st.href = a.href; st.u = true; if (!st.explicitColor) st.c = LINK; }
        else if (m.type === 'textStyle') {
          if (a.color) { st.c = a.color; st.explicitColor = true; }
          if (a.fontSize) st.sz = a.fontSize;
          if (a.fontFamily) st.f = a.fontFamily;
          if (a.letterSpacing) st.ls = a.letterSpacing;
        }
      }
      if (st.href && st.explicitColor) st.c = st.c; // an explicit colour wins over the link blue
      runs.push({ ...st, t: n.text });
    }
    return runs;
  }

  const measure = (font, size, text) => {
    try { return font.widthOfTextAtSize(text, size); }
    catch { return NaN; }
  };
  async function tokenize(runs) {
    const out = [];
    for (const r of runs) {
      const font = await getFont(r.f, r.b, r.i);
      const size = r.sup || r.sub ? r.sz * 0.65 : r.sz;
      const raise = r.sup ? r.sz * 0.35 : r.sub ? -r.sz * 0.12 : 0;
      const key = [r.f, r.b, r.i, size, r.c, r.u, r.s, r.hl, raise, r.href, r.ls].join('|');
      const base = { font, size, raise, c: r.c, u: !!r.u, s: !!r.s, hl: r.hl || null, href: r.href || null, ls: r.ls || 0, key };
      for (const m of r.t.matchAll(/ +|\n|[^ \n]+/g)) {
        let t = m[0];
        if (t === '\n') { out.push({ ...base, kind: 'nl', text: '', w: 0 }); continue; }
        if (t[0] === ' ') { out.push({ ...base, kind: 'space', text: t, w: (font.widthOfTextAtSize(' ', size) + base.ls) * t.length }); continue; }
        let w = measure(font, size, t);
        if (Number.isNaN(w)) { t = Array.from(t).map((ch) => (Number.isNaN(measure(font, size, ch)) ? '?' : ch)).join(''); w = measure(font, size, t); }
        out.push({ ...base, kind: 'word', text: t, w: w + base.ls * Array.from(t).length });
      }
    }
    return out;
  }

  function breakLines(tokens, avail, baseSize) {
    const lines = [];
    let cur = { items: [], w: 0, nl: false, cont: false };
    const trim = (ln) => { while (ln.items.length && ln.items[ln.items.length - 1].kind === 'space') ln.w -= ln.items.pop().w; };
    const hasWord = (ln) => ln.items.some((i) => i.kind === 'word');
    const wrap = () => { trim(cur); if (hasWord(cur)) lines.push(cur); cur = { items: [], w: 0, nl: false, cont: true }; };
    for (const tok of tokens) {
      if (tok.kind === 'nl') { cur.nl = true; trim(cur); lines.push(cur); cur = { items: [], w: 0, nl: false, cont: false }; continue; }
      if (tok.kind === 'space') { if (!cur.items.length && cur.cont) continue; cur.items.push(tok); cur.w += tok.w; continue; }
      if (tok.w <= avail) { if (cur.w + tok.w > avail + 0.01 && cur.items.length) wrap(); cur.items.push(tok); cur.w += tok.w; continue; }
      if (cur.items.length) wrap(); // too long for any line: break by characters
      const put = (text) => { const w = measure(tok.font, tok.size, text) + tok.ls * Array.from(text).length; cur.items.push({ ...tok, text, w }); cur.w += w; };
      let acc = '';
      for (const ch of Array.from(tok.text)) {
        if (acc && measure(tok.font, tok.size, acc + ch) + tok.ls * (Array.from(acc).length + 1) > avail) { put(acc); wrap(); acc = ch; } else acc += ch;
      }
      if (acc) put(acc);
    }
    trim(cur); lines.push(cur);
    for (const ln of lines) ln.size = ln.items.reduce((m, i) => Math.max(m, i.size), 0) || baseSize;
    return lines;
  }

  function addLink(page, x1, y1, x2, y2, href) {
    const c = pdf.context;
    const uri = String(href).replace(/[^\x20-\x7E]/g, (ch) => encodeURIComponent(ch));
    const ref = c.register(c.obj({ Type: 'Annot', Subtype: 'Link', Rect: [x1, y1, x2, y2], Border: [0, 0, 0], A: { Type: 'Action', S: 'URI', URI: PDFString.of(uri) } }));
    page.node.addAnnot(ref);
  }

  function emitLine(page, line, x0, baseline, extra) {
    let x = x0, seg = null;
    const flush = () => {
      if (!seg) return;
      const color = hexRgb(seg.c), sz = seg.size, by = baseline + seg.raise;
      if (seg.hl) page.drawRectangle({ x: seg.x, y: by - sz * 0.25, width: seg.w, height: sz * 1.15, color: hexRgb(seg.hl) });
      if (seg.text.trim()) {
        if (seg.ls) page.pushOperators(setCharacterSpacing(seg.ls));
        page.drawText(seg.text, { x: seg.x, y: by, size: sz, font: seg.font, color });
        if (seg.ls) page.pushOperators(setCharacterSpacing(0));
      }
      const thick = Math.max(0.5, sz * 0.06);
      if (seg.u) page.drawLine({ start: { x: seg.x, y: by - sz * 0.12 }, end: { x: seg.x + seg.w, y: by - sz * 0.12 }, thickness: thick, color });
      if (seg.s) page.drawLine({ start: { x: seg.x, y: by + sz * 0.3 }, end: { x: seg.x + seg.w, y: by + sz * 0.3 }, thickness: thick, color });
      if (seg.href) addLink(page, seg.x, by - sz * 0.25, seg.x + seg.w, by + sz * 0.9, seg.href);
      seg = null;
    };
    for (const it of line.items) {
      const w = it.w + (it.kind === 'space' ? extra * it.text.length : 0);
      if (!extra && seg && seg.key === it.key) { seg.text += it.text; seg.w += w; }
      else { flush(); seg = { text: it.text, x, w, size: it.size, raise: it.raise, font: it.font, c: it.c, u: it.u, s: it.s, hl: it.hl, href: it.href, ls: it.ls, key: it.key }; }
      x += w;
    }
    flush();
  }

  // A fragment is one unit of vertical flow: { h, unit, draw(page, ox, yTop) } or { brk: true }.
  async function textFrags(content, ctx, o) {
    const indent = o.indent || 0, avail = Math.max(40, ctx.w - indent - (o.rightInset || 0));
    const base = { b: !!o.bold, i: false, u: false, s: false, c: o.color || '#000000', sz: o.size, f: o.font || 'sans', hl: null, sup: false, sub: false, href: null, ls: 0 };
    const lines = breakLines(await tokenize(runsOf(content, base)), avail, o.size);
    const marker = ctx.marker && !ctx.marker.used ? ctx.marker : null;
    if (marker) marker.used = true;
    const L = o.L || 1.2;
    return lines.map((ln, i) => {
      const first = i === 0, last = i === lines.length - 1;
      const padTop = first ? (o.before || 0) : 0, padBot = last ? (o.after || 0) : 0, lh = ln.size * L;
      return {
        h: padTop + lh + padBot, unit: ctx.unit,
        draw(page, ox, yTop) {
          const left = ox + ctx.x, baseline = yTop - padTop - baselineOff(ln.size, L);
          if (o.bg) page.drawRectangle({ x: left, y: yTop - (padTop + lh + padBot) + (last ? (o.gap || 0) : 0), width: ctx.w, height: padTop + lh + padBot - (last ? (o.gap || 0) : 0), color: hexRgb(o.bg) });
          let x = left + indent, extra = 0;
          if (o.align === 'center') x += (avail - ln.w) / 2;
          else if (o.align === 'right') x += avail - ln.w;
          else if (o.align === 'justify' && !last && !ln.nl) {
            const spaces = ln.items.filter((t) => t.kind === 'space').reduce((n, t) => n + t.text.length, 0);
            if (spaces) extra = Math.max(0, (avail - ln.w) / spaces);
          }
          if (marker && first) {
            const mf = marker.font || ln.items[0]?.font, ms = ln.items[0]?.size || o.size;
            const f = mf || fontCache.values().next().value;
            page.drawText(marker.text, { x: left - 5 - f.widthOfTextAtSize(marker.text, ms), y: baseline, size: ms, font: f, color: hexRgb(ln.items[0]?.c) });
          }
          emitLine(page, ln, x, baseline, extra);
        },
      };
    });
  }

  async function layoutList(node, ctx, unitFn) {
    const ordered = node.type === 'orderedList', start = node.attrs?.start ?? 1, frags = [];
    for (const [k, li] of (node.content || []).entries()) {
      const bullet = ctx.listDepth === 0 ? '\u2022' : ctx.listDepth === 1 ? '\u2013' : '-';
      const marker = { text: ordered ? `${start + k}.` : bullet, used: false, font: await getFont('sans') };
      frags.push(...await layoutBlocks(li.content || [], { ...ctx, x: ctx.x + LIST_INDENT, w: ctx.w - LIST_INDENT, listDepth: ctx.listDepth + 1, parent: 'li', marker, unit: unitFn ? unitFn(k) : ctx.unit }));
    }
    if (ctx.listDepth === 0 && frags.length) frags[frags.length - 1].h += LIST_AFTER;
    return frags;
  }

  async function layoutTable(node, ctx, unitFn) {
    const rows = node.content || [];
    const ncols = Math.max(1, (rows[0]?.content || []).reduce((n, c) => n + (c.attrs?.colspan || 1), 0));
    const colW = ctx.w / ncols, frags = [];
    for (const [r, row] of rows.entries()) {
      const unit = unitFn(r), cells = [];
      let rowContent = 0;
      for (const cell of row.content || []) {
        const cw = colW * (cell.attrs?.colspan || 1), header = cell.type === 'tableHeader';
        const cf = (await layoutBlocks(cell.content || [], { ...ctx, x: 0, w: cw - 2 * CELL_PAD, listDepth: 0, parent: 'cell', marker: null, unit, bold: header })).filter((f) => !f.brk);
        const ch = cf.reduce((s, f) => s + (f.h || 0), 0);
        rowContent = Math.max(rowContent, ch);
        cells.push({ cw, header, cf });
      }
      const rowH = rowContent + 2 * CELL_PAD + ROW_BORDER;
      frags.push({
        h: rowH + (r === rows.length - 1 ? TABLE_AFTER : 0), unit,
        draw(page, ox, yTop) {
          let cx = ox + ctx.x;
          for (const c of cells) {
            page.drawRectangle({ x: cx, y: yTop - rowH, width: c.cw, height: rowH, color: c.header ? hexRgb('#f1f3f5') : undefined, borderColor: hexRgb('#9ca3af'), borderWidth: ROW_BORDER });
            let yy = yTop - CELL_PAD;
            for (const f of c.cf) { f.draw(page, cx + CELL_PAD, yy); yy -= f.h; }
            cx += c.cw;
          }
        },
      });
    }
    return frags;
  }

  async function layoutBlocks(nodes, ctx) {
    const out = [];
    for (const [idx, n] of nodes.entries()) {
      const a = n.attrs || {}, last = idx === nodes.length - 1;
      switch (n.type) {
        case 'paragraph': case 'heading': {
          const lvl = n.type === 'heading' ? Math.min(4, a.level || 1) : 0, spec = SPEC[lvl];
          let after = a.spaceAfter != null ? a.spaceAfter : spec.after;
          if (ctx.parent === 'li') after = 0; else if (ctx.parent === 'cell') after = last ? 0 : 4;
          out.push(...await textFrags(n.content, ctx, { size: spec.size, bold: lvl > 0 || ctx.bold, L: a.lineHeight || 1.2, before: spec.before, after, align: a.textAlign || 'left', indent: (a.indent || 0) * 24 }));
          break;
        }
        case 'codeBlock': {
          const text = (n.content || []).map((c) => c.text || '').join('');
          out.push(...await textFrags([{ type: 'text', text }], ctx, { size: 10, font: 'mono', L: 1.3, before: 6, after: 6 + 8, gap: 8, bg: '#f3f4f6', indent: 8, rightInset: 8 }));
          break;
        }
        case 'blockquote': {
          const inner = await layoutBlocks(n.content || [], { ...ctx, x: ctx.x + QUOTE_INDENT, w: ctx.w - QUOTE_INDENT, parent: 'blockquote' });
          for (const f of inner) {
            if (f.brk) continue;
            const draw = f.draw;
            f.draw = (page, ox, y) => { page.drawRectangle({ x: ox + ctx.x + 6, y: y - f.h, width: 2.5, height: f.h, color: hexRgb('#c4c7cc') }); draw(page, ox, y); };
          }
          out.push(...inner);
          break;
        }
        case 'bulletList': case 'orderedList': out.push(...await layoutList(n, ctx)); break;
        case 'table': out.push(...await layoutTable(n, ctx, () => ctx.unit)); break;
        case 'horizontalRule':
          out.push({ h: 14, unit: ctx.unit, draw: (page, ox, y) => page.drawLine({ start: { x: ox + ctx.x, y: y - 7 }, end: { x: ox + ctx.x + ctx.w, y: y - 7 }, thickness: 0.75, color: hexRgb('#9ca3af') }) });
          break;
        case 'pageBreak': out.push({ brk: true }); break;
        case 'image': {
          const emb = await getImage(a.__i);
          if (!emb) break;
          const ratio = a.ratio || emb.height / emb.width;
          const w = Math.min(ctx.w * (a.width / 100), (d.contentHPt - 45) / ratio), h = w * ratio; // never taller than a page, like the editor
          const cap = a.caption ? await textFrags([{ type: 'text', text: a.caption }], { ...ctx, x: 0, w, marker: null }, { size: 9, color: '#555555', before: 3, after: 0, align: 'center' }) : [];
          const capH = cap.reduce((s, f) => s + f.h, 0);
          out.push({
            h: h + capH + 8, unit: ctx.unit,
            draw(page, ox, y) {
              const x = ox + ctx.x + (a.align === 'center' ? (ctx.w - w) / 2 : a.align === 'right' ? ctx.w - w : 0);
              page.drawImage(emb, { x, y: y - h, width: w, height: h });
              if (a.border) page.drawRectangle({ x, y: y - h, width: w, height: h, borderColor: hexRgb(a.borderColor), borderWidth: 0.75 });
              let yy = y - h; for (const f of cap) { f.draw(page, x, yy); yy -= f.h; }
            },
          });
          break;
        }
        default: break;
      }
    }
    return out;
  }

  // ------------------------------------------------------------ flow into pages
  const pages = [];
  let page, y, atTop;
  const newPage = () => {
    page = pdf.addPage([W, H]); pages.push(page); y = top; atTop = true;
    if (settings.background && settings.background.toLowerCase() !== '#ffffff') page.drawRectangle({ x: 0, y: 0, width: W, height: H, color: hexRgb(settings.background) });
    if (settings.border?.on) { const inset = 18, bw = Math.max(0.5, (settings.border.width || 1) * 0.75); page.drawRectangle({ x: inset, y: inset, width: W - 2 * inset, height: H - 2 * inset, borderColor: hexRgb(settings.border.color), borderWidth: bw }); }
  };
  newPage();

  const topNodes = json?.content || [];
  let force = false, prevEd;
  for (const [i, node] of topNodes.entries()) {
    const base = { x: 0, w: d.contentWPt, listDepth: 0, parent: 'doc', marker: null, unit: String(i), bold: false };
    let frags;
    if (node.type === 'table') frags = await layoutTable(node, base, (r) => `${i}.${r}`);
    else if (node.type === 'bulletList' || node.type === 'orderedList') frags = await layoutList(node, base, (k) => `${i}.${k}`);
    else frags = await layoutBlocks([node], base);
    for (const f of frags) {
      if (f.brk) { force = true; continue; }
      const ed = pageMap[f.unit];
      let fresh = false;
      if (!atTop) {
        if (force) fresh = true;
        else if (ed !== undefined && prevEd !== undefined && ed !== prevEd) fresh = true;
        else if (y - f.h < bottom - 4) fresh = true; // overflow safety net (4 pt of tolerance)
      }
      if (fresh) newPage();
      force = false; if (ed !== undefined) prevEd = ed;
      f.draw(page, d.ml, y); y -= f.h; atTop = false;
    }
    onProgress((i + 1) / Math.max(1, topNodes.length));
  }

  // ------------------------------------------------------------ headers, footers, page numbers
  const sans = await getFont('sans');
  const total = pages.length;
  pages.forEach((pg, i) => {
    for (const it of hfItems(settings, d, i + 1, total)) {
      const safe = Array.from(it.text).map((ch) => (Number.isNaN(measure(sans, 9, ch)) ? '?' : ch)).join('');
      const w = sans.widthOfTextAtSize(safe, 9);
      const x = it.align === 'left' ? d.ml : it.align === 'right' ? W - d.mr - w : d.ml + (d.contentWPt - w) / 2;
      pg.drawText(safe, { x, y: it.y, size: 9, font: sans, color: rgb(0.35, 0.37, 0.4) });
    }
  });
  return pdf.save({ useObjectStreams: true });
}
