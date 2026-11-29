// Tiptap extensions for the document editor: typography attributes, page break, resizable image and live pagination.
import { Extension, Node, mergeAttributes } from '@tiptap/core';
import { closeHistory } from '@tiptap/pm/history';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import { PAGE_GAP_PX, PX, pageDims } from './pageSettings';

export const FAMILIES = {
  sans: { label: 'Sans serif (Helvetica)', css: 'Helvetica, Arial, "Liberation Sans", sans-serif' },
  serif: { label: 'Serif (Times)', css: '"Times New Roman", Times, "Liberation Serif", serif' },
  mono: { label: 'Monospace (Courier)', css: '"Courier New", Courier, "Liberation Mono", monospace' },
};
export const familyOf = (css = '') => {
  const s = css.toLowerCase();
  if (/courier|mono/.test(s)) return 'mono';
  if (/times|georgia|garamond/.test(s) || (/serif/.test(s) && !/sans/.test(s))) return 'serif';
  return 'sans';
};
const ptOf = (v) => {
  const m = String(v || '').trim().match(/^([\d.]+)(px|pt)$/);
  if (!m) return null;
  const pt = m[2] === 'px' ? +m[1] * 0.75 : +m[1];
  return pt >= 1 && pt <= 400 ? Math.round(pt * 10) / 10 : null;
};

/** fontSize (pt), fontFamily (key) and letterSpacing (pt) live on the textStyle mark next to colour. */
export const TextStyleExtras = Extension.create({
  name: 'textStyleExtras',
  addGlobalAttributes() {
    return [{
      types: ['textStyle'],
      attributes: {
        fontSize: { default: null, parseHTML: (el) => ptOf(el.style.fontSize), renderHTML: (a) => (a.fontSize ? { style: `font-size: ${a.fontSize}pt` } : {}) },
        fontFamily: { default: null, parseHTML: (el) => (el.style.fontFamily ? familyOf(el.style.fontFamily) : null), renderHTML: (a) => (a.fontFamily ? { style: `font-family: ${FAMILIES[a.fontFamily]?.css}` } : {}) },
        letterSpacing: { default: null, parseHTML: (el) => ptOf(el.style.letterSpacing), renderHTML: (a) => (a.letterSpacing ? { style: `letter-spacing: ${a.letterSpacing}pt` } : {}) },
      },
    }];
  },
  addCommands() {
    const set = (attrs) => () => ({ chain }) => chain().setMark('textStyle', attrs).run();
    const unset = (key) => () => ({ chain }) => chain().setMark('textStyle', { [key]: null }).removeEmptyTextStyle().run();
    return {
      setFontSize: (n) => set({ fontSize: n })(), unsetFontSize: unset('fontSize'),
      setFontFamily: (f) => set({ fontFamily: f })(), unsetFontFamily: unset('fontFamily'),
      setLetterSpacing: (n) => (n ? set({ letterSpacing: n })() : unset('letterSpacing')()),
    };
  },
});

/** lineHeight (multiplier), spaceAfter (pt) and indent (levels of 24 pt) on paragraphs and headings. */
export const ParagraphExtras = Extension.create({
  name: 'paragraphExtras',
  addGlobalAttributes() {
    return [{
      types: ['paragraph', 'heading'],
      attributes: {
        lineHeight: { default: null, parseHTML: (el) => { const v = parseFloat(el.style.lineHeight); return /^[\d.]+$/.test(el.style.lineHeight || '') && v > 0 ? v : null; }, renderHTML: (a) => (a.lineHeight ? { style: `line-height: ${a.lineHeight}` } : {}) },
        spaceAfter: { default: null, parseHTML: () => null, renderHTML: (a) => (a.spaceAfter != null ? { style: `padding-bottom: ${a.spaceAfter}pt` } : {}) },
        indent: { default: 0, parseHTML: () => 0, renderHTML: (a) => (a.indent ? { style: `margin-left: ${a.indent * 24}pt` } : {}) },
      },
    }];
  },
  addCommands() {
    const both = (attrs) => ({ chain }) => chain().updateAttributes('paragraph', attrs).updateAttributes('heading', attrs).run();
    return {
      setLineHeight: (v) => both({ lineHeight: v }),
      setSpaceAfter: (v) => both({ spaceAfter: v }),
      changeIndent: (d) => ({ state, tr, dispatch }) => {
        let changed = false;
        state.doc.nodesBetween(state.selection.from, state.selection.to, (node, pos) => {
          if (node.type.name !== 'paragraph' && node.type.name !== 'heading') return;
          const cur = node.attrs.indent || 0, n = Math.max(0, Math.min(8, cur + d));
          if (n !== cur) { tr.setNodeMarkup(pos, undefined, { ...node.attrs, indent: n }); changed = true; }
        });
        if (changed && dispatch) dispatch(tr);
        return changed;
      },
    };
  },
});

export const PageBreak = Node.create({
  name: 'pageBreak', group: 'block', atom: true, selectable: true,
  parseHTML: () => [{ tag: 'div[data-page-break]' }],
  renderHTML: () => ['div', { 'data-page-break': '', class: 'page-break' }],
  addCommands() { return { insertPageBreak: () => ({ chain }) => chain().insertContent([{ type: 'pageBreak' }, { type: 'paragraph' }]).run() }; },
});

/** Figure with an image, optional caption, border, alignment and drag handle. width is a percentage of the writable width. */
export const ResizableImage = Node.create({
  name: 'image', group: 'block', atom: true, draggable: true, selectable: true,
  addAttributes() {
    return {
      src: { default: null }, alt: { default: '' },
      width: { default: 60 }, ratio: { default: 0.6 },
      align: { default: 'left' }, caption: { default: '' },
      border: { default: false }, borderColor: { default: '#9ca3af' },
    };
  },
  parseHTML() {
    return [
      { tag: 'figure[data-wimg]', getAttrs: (el) => { const img = el.querySelector('img'); if (!img?.src.startsWith('data:image/')) return false; return { src: img.src, alt: img.alt || '', width: +el.dataset.width || 60, ratio: +el.dataset.ratio || 0.6, align: el.dataset.align || 'left', caption: el.querySelector('figcaption')?.textContent || '', border: el.dataset.border === '1', borderColor: el.dataset.borderColor || '#9ca3af' }; } },
      { tag: 'img[src^="data:image/"]', getAttrs: (el) => ({ src: el.getAttribute('src'), alt: el.alt || '', ratio: el.naturalWidth ? el.naturalHeight / el.naturalWidth : 0.6 }) },
    ];
  },
  renderHTML({ node }) {
    const a = node.attrs;
    return ['figure', { 'data-wimg': '', 'data-width': a.width, 'data-ratio': a.ratio, 'data-align': a.align, 'data-border': a.border ? '1' : '0', 'data-border-color': a.borderColor }, ['img', { src: a.src, alt: a.alt }], ...(a.caption ? [['figcaption', a.caption]] : [])];
  },
  addNodeView() {
    return ({ node, getPos, editor }) => {
      const fig = document.createElement('figure'); fig.className = 'wimg'; fig.contentEditable = 'false';
      const img = document.createElement('img'); img.draggable = false;
      const cap = document.createElement('figcaption');
      const handle = document.createElement('span'); handle.className = 'wimg-handle'; handle.title = 'Drag to resize';
      fig.append(img, cap, handle);
      let current = node;
      const paint = (n) => {
        const a = n.attrs;
        img.src = a.src; img.alt = a.alt || '';
        fig.style.width = `${a.width}%`;
        fig.style.maxWidth = `calc((var(--ch) - 60px) / ${a.ratio || 0.6})`; // never taller than a page
        fig.style.marginLeft = a.align === 'left' ? '0' : 'auto';
        fig.style.marginRight = a.align === 'right' ? '0' : a.align === 'center' ? 'auto' : '0';
        img.style.border = a.border ? `1px solid ${a.borderColor}` : '0';
        cap.textContent = a.caption || ''; cap.style.display = a.caption ? 'block' : 'none';
      };
      paint(node);
      handle.addEventListener('pointerdown', (e) => {
        e.preventDefault(); e.stopPropagation();
        const startX = e.clientX, startW = current.attrs.width;
        const scale = fig.getBoundingClientRect().width / fig.offsetWidth || 1;
        const avail = fig.parentElement.clientWidth - parseFloat(getComputedStyle(fig.parentElement).paddingLeft) - parseFloat(getComputedStyle(fig.parentElement).paddingRight);
        const move = (ev) => {
          const w = Math.max(5, Math.min(100, Math.round(startW + ((ev.clientX - startX) / scale / avail) * 100)));
          if (w !== current.attrs.width) editor.view.dispatch(editor.state.tr.setNodeMarkup(getPos(), undefined, { ...current.attrs, width: w }));
        };
        const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); };
        window.addEventListener('pointermove', move); window.addEventListener('pointerup', up);
      });
      return {
        dom: fig,
        update: (n) => { if (n.type !== current.type) return false; current = n; paint(n); return true; },
        selectNode: () => fig.classList.add('is-selected'),
        deselectNode: () => fig.classList.remove('is-selected'),
        stopEvent: (e) => e.target === handle,
        ignoreMutation: () => true,
      };
    };
  },
});

// ---------------------------------------------------------------- pagination
export const paginationKey = new PluginKey('pagination');

/** The units that can move to the next page: top-level blocks, table rows and top-level list items. Keys match the PDF exporter. */
export function enumerateUnits(doc) {
  const units = [];
  doc.forEach((node, offset, i) => {
    const name = node.type.name;
    if (name === 'table') node.forEach((_row, ro, r) => units.push({ key: `${i}.${r}`, pos: offset + 1 + ro, kind: 'tr', container: offset, last: r === node.childCount - 1 }));
    else if (name === 'bulletList' || name === 'orderedList') node.forEach((_li, lo, r) => units.push({ key: `${i}.${r}`, pos: offset + 1 + lo, kind: 'li', container: offset, last: r === node.childCount - 1 }));
    else units.push({ key: String(i), pos: offset, kind: 'div', brk: name === 'pageBreak' });
  });
  return units;
}

function spacerEl(kind, h) {
  const wrap = document.createElement(kind === 'tr' ? 'tr' : kind === 'li' ? 'li' : 'div');
  wrap.className = 'pg-spacer'; wrap.contentEditable = 'false';
  if (kind === 'tr') { const td = document.createElement('td'); td.colSpan = 99; td.style.cssText = `height:${h}px;padding:0;border:0`; wrap.append(td); }
  else wrap.style.height = `${h}px`;
  return wrap;
}

export const Pagination = Extension.create({
  name: 'pagination',
  addOptions() { return { getSettings: () => ({}), onChange: () => {} }; },
  addProseMirrorPlugins() {
    const opts = this.options;
    return [new Plugin({
      key: paginationKey,
      state: {
        init: () => ({ decos: DecorationSet.empty, pageMap: {}, pages: 1, sig: '' }),
        apply(tr, old) {
          const meta = tr.getMeta(paginationKey);
          if (meta?.spacers) {
            const decos = meta.spacers.map((s) => Decoration.widget(s.pos, () => spacerEl(s.kind, s.h), { side: -1, key: `pg-${s.pos}-${s.kind}-${Math.round(s.h)}`, ignoreSelection: true }));
            return { decos: DecorationSet.create(tr.doc, decos), pageMap: meta.pageMap, pages: meta.pages, sig: meta.sig };
          }
          return { ...old, decos: old.decos.map(tr.mapping, tr.doc) };
        },
      },
      props: { decorations(state) { return paginationKey.getState(state)?.decos; } },
      view(view) {
        let raf = 0, destroyed = false;
        const compute = () => {
          raf = 0;
          if (destroyed || !view.dom.isConnected) return;
          const d = pageDims(opts.getSettings());
          const contentH = d.contentHPt * PX, zone = (d.mt + d.mb) * PX + PAGE_GAP_PX;
          const rect = view.dom.getBoundingClientRect();
          const scale = rect.width / (view.dom.offsetWidth || rect.width) || 1;
          const spacers = [], pageMap = {};
          let page = 0, y = 0, force = false;
          for (const u of enumerateUnits(view.state.doc)) {
            if (u.brk) { pageMap[u.key] = page; force = true; continue; }
            const el = view.nodeDOM(u.pos);
            let h = el && el.getBoundingClientRect ? el.getBoundingClientRect().height / scale : 0;
            if (u.last && u.container != null) { const c = view.nodeDOM(u.container); if (c) h += parseFloat(getComputedStyle(c).paddingBottom) || 0; }
            if (y > 0 && (force || (y + h > contentH + 0.5 && h <= contentH + 0.5))) {
              spacers.push({ pos: u.pos, kind: u.kind, h: Math.max(0, contentH - y) + zone }); page++; y = 0;
            }
            force = false; pageMap[u.key] = page; y += h;
            if (y > contentH + 0.5) { page += Math.floor(y / contentH); y %= contentH; }
          }
          const pages = page + 1;
          const sig = JSON.stringify([spacers.map((s) => [s.pos, Math.round(s.h * 10)]), pageMap, pages]);
          if (sig !== paginationKey.getState(view.state).sig) {
            view.dispatch(view.state.tr.setMeta(paginationKey, { spacers, pageMap, pages, sig }).setMeta('addToHistory', false));
            opts.onChange({ pages, pageMap });
          }
        };
        const schedule = () => { if (!raf) raf = requestAnimationFrame(compute); };
        const ro = new ResizeObserver(schedule); ro.observe(view.dom);
        schedule();
        return { update: schedule, destroy() { destroyed = true; ro.disconnect(); if (raf) cancelAnimationFrame(raf); } };
      },
    })];
  },
});

/** Keeps an empty paragraph after tables, images, rules and page breaks so there is always somewhere to type. */
export const TrailingParagraph = Extension.create({
  name: 'trailingParagraph',
  addProseMirrorPlugins() {
    const needs = new Set(['table', 'image', 'pageBreak', 'horizontalRule', 'codeBlock']);
    return [new Plugin({
      key: new PluginKey('trailingParagraph'),
      appendTransaction(_trs, _old, state) {
        const last = state.doc.lastChild;
        if (!last || !needs.has(last.type.name)) return null;
        return state.tr.insert(state.doc.content.size, state.schema.nodes.paragraph.create()).setMeta('addToHistory', false);
      },
    })];
  },
});

/** Cut and paste always become their own undo step, even right after typing (Ctrl+Z then restores exactly what was cut). */
export const HistoryBoundaries = Extension.create({
  name: 'historyBoundaries',
  addProseMirrorPlugins() {
    const close = (view) => { view.dispatch(closeHistory(view.state.tr)); return false; };
    return [new Plugin({ key: new PluginKey('historyBoundaries'), props: { handleDOMEvents: { cut: close, paste: close } } })];
  },
});
