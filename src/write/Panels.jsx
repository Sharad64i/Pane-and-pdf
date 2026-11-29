import { useEffect, useRef, useState } from 'react';
import {
  ArrowDown, ArrowUp, Code, Copy, Crop, FileText, Heading1, Heading2, ImagePlus, Link2, List, ListOrdered, Minus,
  Quote, Replace, RotateCcw, RotateCw, SeparatorHorizontal, Table, Trash2, Unlink,
} from 'lucide-react';
import { Button } from '../ui';
import ColorPicker from './ColorPicker';
import { CropDialog } from './Dialogs';
import { ACCEPT, readImageFile, rotateImage } from './images';
import { PAGE_SIZES } from './pageSettings';

const FIELD = 'w-full rounded-ui border border-line bg-surface px-2 py-1.5 text-sm';
const TAB = (on) => `flex-1 rounded-ui px-2 py-1.5 text-sm font-medium ${on ? 'bg-brand text-brand-fg' : 'text-muted hover:bg-surface-2'}`;
const Section = ({ title, children }) => <section className="space-y-2 border-b border-line pb-4"><h3 className="text-xs font-semibold uppercase tracking-wide text-muted">{title}</h3>{children}</section>;
const Row = ({ label, children }) => <label className="block text-sm"><span className="mb-1 block text-muted">{label}</span>{children}</label>;
const mb = (e) => e.preventDefault();

// ---------------------------------------------------------------- page helpers
const nodeText = (n) => (n.type === 'text' ? n.text || '' : (n.content || []).map(nodeText).join(' '));
const snippet = (nodes) => {
  const t = nodes.map(nodeText).join(' ').replace(/\s+/g, ' ').trim();
  if (t) return t.length > 70 ? `${t.slice(0, 70)}…` : t;
  return nodes.some((n) => n.type === 'image') ? 'Image' : nodes.some((n) => n.type === 'table') ? 'Table' : '(empty page)';
};
/** Groups top-level nodes by the page they start on. A table or list spanning pages belongs to its first page. */
export function pageRanges(count, pageMap) {
  const first = new Array(count).fill(null);
  for (const [k, p] of Object.entries(pageMap || {})) { const i = parseInt(k, 10); if (i < count) first[i] = first[i] == null ? p : Math.min(first[i], p); }
  const ranges = [];
  first.forEach((p, i) => {
    const page = p ?? (ranges.at(-1)?.page ?? 0), last = ranges.at(-1);
    if (last && last.page === page) last.to = i; else ranges.push({ page, from: i, to: i });
  });
  return ranges;
}
const clone = (v) => JSON.parse(JSON.stringify(v));
const BRK = { type: 'pageBreak' };
const endsWithBreak = (a) => a.length > 0 && a.at(-1).type === 'pageBreak';

function rebuild(editor, groups, breakAfter) {
  const out = [];
  groups.forEach((g, i) => {
    const last = i === groups.length - 1;
    let nodes = [...g];
    if (last) while (endsWithBreak(nodes)) nodes = nodes.slice(0, -1);
    else if (breakAfter.has(i) && !endsWithBreak(nodes)) nodes.push(BRK);
    out.push(...nodes);
  });
  editor.chain().focus().setContent({ type: 'doc', content: out.length ? out : [{ type: 'paragraph' }] }, true).run();
}
function pageAction(editor, ranges, idx, action) {
  const nodes = editor.getJSON().content || [];
  const groups = ranges.map((r) => nodes.slice(r.from, r.to + 1));
  if (action === 'duplicate') {
    let copy = clone(groups[idx]); while (endsWithBreak(copy)) copy = copy.slice(0, -1);
    groups.splice(idx + 1, 0, copy); rebuild(editor, groups, new Set([idx, idx + 1]));
  } else if (action === 'delete') {
    if (groups.length === 1) rebuild(editor, [[{ type: 'paragraph' }]], new Set()); else { groups.splice(idx, 1); rebuild(editor, groups, new Set()); }
  } else {
    const j = idx + (action === 'up' ? -1 : 1);
    if (j < 0 || j >= groups.length) return;
    [groups[idx], groups[j]] = [groups[j], groups[idx]]; rebuild(editor, groups, new Set([Math.min(idx, j), Math.max(idx, j)]));
  }
}

// ---------------------------------------------------------------- left sidebar
export function LeftPanel({ editor, pagesInfo, onLink, onTable, onImage, onGoPage }) {
  const [tab, setTab] = useState('outline');
  const headings = [];
  editor.state.doc.descendants((n, pos) => { if (n.type.name === 'heading') headings.push({ level: n.attrs.level, text: n.textContent || '(empty heading)', pos }); });
  const json = editor.getJSON(), count = (json.content || []).length;
  const ranges = pageRanges(count, pagesInfo.pageMap);
  const c = () => editor.chain().focus();
  const insert = [
    ['Heading 1', Heading1, () => c().setHeading({ level: 1 }).run()], ['Heading 2', Heading2, () => c().setHeading({ level: 2 }).run()],
    ['Bulleted list', List, () => c().toggleBulletList().run()], ['Numbered list', ListOrdered, () => c().toggleOrderedList().run()],
    ['Quote', Quote, () => c().toggleBlockquote().run()], ['Code block', Code, () => c().toggleCodeBlock().run()],
    ['Table…', Table, onTable], ['Image…', ImagePlus, onImage], ['Link…', Link2, onLink],
    ['Horizontal line', Minus, () => c().setHorizontalRule().run()], ['Page break', SeparatorHorizontal, () => c().insertPageBreak().run()],
  ];
  return (
    <div className="flex h-full flex-col">
      <div className="flex gap-1 p-2" role="tablist">
        {[['outline', 'Outline'], ['pages', 'Pages'], ['insert', 'Insert']].map(([k, l]) => (
          <button key={k} role="tab" aria-selected={tab === k} type="button" className={TAB(tab === k)} onClick={() => setTab(k)}>{l}</button>
        ))}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto p-3">
        {tab === 'outline' && (headings.length ? (
          <ul className="space-y-0.5">
            {headings.map((h) => (
              <li key={h.pos}><button type="button" className="w-full truncate rounded-ui px-2 py-1 text-left text-sm hover:bg-surface-2" style={{ paddingLeft: 8 + (h.level - 1) * 12 }}
                onClick={() => { editor.chain().focus().setTextSelection(h.pos + 1).scrollIntoView().run(); }}>{h.text}</button></li>
            ))}
          </ul>
        ) : <p className="text-sm text-muted">Headings you add (Heading 1–4) appear here. Click one to jump to it.</p>)}

        {tab === 'pages' && (
          <ul className="space-y-2">
            {ranges.map((r, i) => (
              <li key={r.from} className="rounded-ui border border-line p-2">
                <button type="button" className="flex w-full items-start gap-2 text-left" onClick={() => onGoPage(r.page + 1)}>
                  <FileText size={16} className="mt-0.5 shrink-0 text-muted" />
                  <span className="min-w-0"><span className="block text-sm font-medium">Page {r.page + 1}</span><span className="line-clamp-2 block break-words text-xs text-muted">{snippet(json.content.slice(r.from, r.to + 1))}</span></span>
                </button>
                <div className="mt-2 flex gap-1">
                  <Button size="icon" variant="ghost" aria-label={`Move page ${r.page + 1} up`} disabled={i === 0} onClick={() => pageAction(editor, ranges, i, 'up')}><ArrowUp size={14} /></Button>
                  <Button size="icon" variant="ghost" aria-label={`Move page ${r.page + 1} down`} disabled={i === ranges.length - 1} onClick={() => pageAction(editor, ranges, i, 'down')}><ArrowDown size={14} /></Button>
                  <Button size="icon" variant="ghost" aria-label={`Duplicate page ${r.page + 1}`} onClick={() => pageAction(editor, ranges, i, 'duplicate')}><Copy size={14} /></Button>
                  <Button size="icon" variant="ghost" aria-label={`Delete page ${r.page + 1}`} onClick={() => { if (window.confirm(`Delete page ${r.page + 1} and its content?`)) pageAction(editor, ranges, i, 'delete'); }}><Trash2 size={14} /></Button>
                </div>
              </li>
            ))}
            <li className="text-xs text-muted">Moving or duplicating a page inserts page breaks around it so it stays on its own page.</li>
          </ul>
        )}

        {tab === 'insert' && (
          <div className="grid grid-cols-2 gap-2">
            {insert.map(([label, Icon, run]) => (
              <button key={label} type="button" onMouseDown={mb} onClick={run} className="flex flex-col items-center gap-1 rounded-ui border border-line p-2.5 text-xs hover:bg-surface-2"><Icon size={18} />{label}</button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- right sidebar
export function RightPanel({ editor, settings, onSettings, dims, onLink, setNotice }) {
  const [tab, setTab] = useState('text');
  const [crop, setCrop] = useState(false);
  const fileRef = useRef(null);
  const chain = () => editor.chain().focus();
  const ts = editor.getAttributes('textStyle');
  const para = editor.isActive('heading') ? editor.getAttributes('heading') : editor.getAttributes('paragraph');
  const isImage = editor.isActive('image'), inTable = editor.isActive('table');
  const img = editor.getAttributes('image');
  useEffect(() => { if (isImage) setTab('image'); }, [isImage]);
  useEffect(() => { if (inTable) setTab('table'); }, [inTable]);
  const s = settings, set = (patch) => onSettings(patch);
  const m = (k) => (e) => set({ margins: { ...s.margins, [k]: e.target.value === '' ? '' : +e.target.value } });
  const num = (v) => (v === '' || v == null ? '' : v);

  const maxWidthFor = (ratio) => Math.max(5, Math.min(100, Math.floor((dims.contentHPt / ratio / dims.contentWPt) * 100)));
  const patchImage = (p) => chain().updateAttributes('image', p).run();
  const applyImageSource = (r) => patchImage({ src: r.src, ratio: r.ratio, width: Math.min(img.width, maxWidthFor(r.ratio)) });
  const rotate = async (deg) => { try { applyImageSource(await rotateImage(img.src, deg)); } catch (e) { setNotice(e.message); } };
  const replace = async (file) => { try { applyImageSource(await readImageFile(file)); } catch (e) { setNotice(e.message); } };

  return (
    <div className="flex h-full flex-col">
      <div className="flex gap-1 p-2" role="tablist">
        {[['text', 'Text'], ['page', 'Page'], ['image', 'Image'], ['table', 'Table']].map(([k, l]) => <button key={k} role="tab" aria-selected={tab === k} type="button" className={TAB(tab === k)} onClick={() => setTab(k)}>{l}</button>)}
      </div>
      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-3">
        {tab === 'text' && (<>
          <Section title="Paragraph">
            <Row label="Line spacing"><select className={FIELD} value={String(para.lineHeight ?? '')} onChange={(e) => chain().setLineHeight(e.target.value ? +e.target.value : null).run()}><option value="">1.2 (default)</option>{[1, 1.15, 1.5, 2, 2.5, 3].map((v) => <option key={v} value={v}>{v}</option>)}</select></Row>
            <Row label="Space after paragraph (pt)"><input type="number" min={0} max={72} step={1} className={FIELD} placeholder="default" value={num(para.spaceAfter)} onChange={(e) => chain().setSpaceAfter(e.target.value === '' ? null : Math.max(0, Math.min(72, +e.target.value))).run()} /></Row>
            <div className="flex items-center justify-between text-sm"><span className="text-muted">Indent: level {para.indent || 0}</span>
              <span className="flex gap-1"><Button size="sm" onMouseDown={mb} onClick={() => chain().changeIndent(-1).run()}>Less</Button><Button size="sm" onMouseDown={mb} onClick={() => chain().changeIndent(1).run()}>More</Button></span></div>
          </Section>
          <Section title="Character">
            <Row label="Letter spacing (pt)"><input type="number" min={-2} max={20} step={0.5} className={FIELD} placeholder="0" value={num(ts.letterSpacing)} onChange={(e) => chain().setLetterSpacing(+e.target.value || null).run()} /></Row>
            <Button size="sm" onMouseDown={mb} onClick={() => chain().unsetAllMarks().run()}>Remove character formatting</Button>
          </Section>
          <Section title="Link">
            {editor.isActive('link') ? (<>
              <p className="break-all text-sm">{editor.getAttributes('link').href}</p>
              <div className="flex gap-2"><Button size="sm" onClick={onLink}><Link2 size={14} /> Edit</Button><Button size="sm" onClick={() => chain().extendMarkRange('link').unsetLink().run()}><Unlink size={14} /> Remove</Button></div>
            </>) : <><p className="text-sm text-muted">Select text and press Ctrl+K to link it.</p><Button size="sm" onClick={onLink}><Link2 size={14} /> Insert link</Button></>}
          </Section>
        </>)}

        {tab === 'page' && (<>
          <Section title="Size">
            <Row label="Paper size"><select className={FIELD} value={s.size} onChange={(e) => set({ size: e.target.value })}>{Object.entries(PAGE_SIZES).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}</select></Row>
            {s.size === 'custom' && <div className="grid grid-cols-2 gap-2"><Row label="Width (mm)"><input type="number" min={50} max={1000} className={FIELD} value={s.customW} onChange={(e) => set({ customW: +e.target.value })} /></Row><Row label="Height (mm)"><input type="number" min={50} max={1500} className={FIELD} value={s.customH} onChange={(e) => set({ customH: +e.target.value })} /></Row></div>}
            <Row label="Orientation"><select className={FIELD} value={s.orientation} onChange={(e) => set({ orientation: e.target.value })}><option value="portrait">Portrait</option><option value="landscape">Landscape</option></select></Row>
          </Section>
          <Section title="Margins (mm)">
            <div className="grid grid-cols-2 gap-2">{['top', 'bottom', 'left', 'right'].map((k) => <Row key={k} label={k[0].toUpperCase() + k.slice(1)}><input type="number" min={0} max={100} step={1} className={FIELD} value={num(s.margins[k])} onChange={m(k)} /></Row>)}</div>
          </Section>
          <Section title="Appearance">
            <div className="flex items-center justify-between text-sm"><span>Page colour</span><ColorPicker label="Page background colour" fallback="#ffffff" value={s.background} onChange={(c) => set({ background: c })} onClear={() => set({ background: '#ffffff' })} clearLabel="White"><span aria-hidden className="h-4 w-4 rounded border border-line" style={{ background: s.background }} /></ColorPicker></div>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={s.border.on} onChange={(e) => set({ border: { ...s.border, on: e.target.checked } })} /> Page border</label>
            {s.border.on && <div className="grid grid-cols-2 items-end gap-2"><Row label="Width (px)"><input type="number" min={1} max={8} className={FIELD} value={s.border.width} onChange={(e) => set({ border: { ...s.border, width: Math.max(1, Math.min(8, +e.target.value || 1)) } })} /></Row>
              <div className="flex items-center gap-2 pb-1 text-sm">Colour<ColorPicker label="Border colour" value={s.border.color} onChange={(c) => set({ border: { ...s.border, color: c } })}><span aria-hidden className="h-4 w-4 rounded border border-line" style={{ background: s.border.color }} /></ColorPicker></div></div>}
          </Section>
          <Section title="Header and footer">
            <p className="text-xs text-muted">Use {'{page}'} and {'{pages}'} for page numbers.</p>
            {['header', 'footer'].map((k) => (
              <div key={k} className="grid grid-cols-[1fr_auto] gap-2">
                <Row label={k[0].toUpperCase() + k.slice(1)}><input className={FIELD} maxLength={120} value={s[k].text} onChange={(e) => set({ [k]: { ...s[k], text: e.target.value } })} /></Row>
                <Row label="Align"><select className={FIELD} value={s[k].align} onChange={(e) => set({ [k]: { ...s[k], align: e.target.value } })}><option value="left">Left</option><option value="center">Centre</option><option value="right">Right</option></select></Row>
              </div>
            ))}
          </Section>
          <Section title="Page numbers">
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={s.numbering.on} onChange={(e) => set({ numbering: { ...s.numbering, on: e.target.checked } })} /> Number the pages</label>
            {s.numbering.on && <div className="grid grid-cols-2 gap-2">
              <Row label="Position"><select className={FIELD} value={s.numbering.position} onChange={(e) => set({ numbering: { ...s.numbering, position: e.target.value } })}>{[['bottom-center', 'Bottom centre'], ['bottom-right', 'Bottom right'], ['bottom-left', 'Bottom left'], ['top-center', 'Top centre'], ['top-right', 'Top right'], ['top-left', 'Top left']].map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></Row>
              <Row label="Format"><select className={FIELD} value={s.numbering.format} onChange={(e) => set({ numbering: { ...s.numbering, format: e.target.value } })}><option value="n">3</option><option value="page">Page 3</option><option value="page-of">Page 3 of 7</option></select></Row></div>}
          </Section>
        </>)}

        {tab === 'image' && (isImage ? (<>
          <Section title="Size and position">
            <Row label={`Width: ${img.width}% of the page`}><input type="range" min={5} max={maxWidthFor(img.ratio)} value={Math.min(img.width, maxWidthFor(img.ratio))} onChange={(e) => patchImage({ width: +e.target.value })} className="w-full" /></Row>
            <div className="flex gap-1" role="group" aria-label="Alignment">{[['left', 'Left'], ['center', 'Centre'], ['right', 'Right']].map(([v, l]) => <Button key={v} size="sm" variant={img.align === v ? 'primary' : 'secondary'} onMouseDown={mb} onClick={() => patchImage({ align: v })}>{l}</Button>)}</div>
            <p className="text-xs text-muted">Tip: drag the corner handle on the image to resize it.</p>
          </Section>
          <Section title="Edit">
            <div className="flex flex-wrap gap-2">
              <Button size="sm" onClick={() => rotate(-90)}><RotateCcw size={14} /> Rotate left</Button>
              <Button size="sm" onClick={() => rotate(90)}><RotateCw size={14} /> Rotate right</Button>
              <Button size="sm" onClick={() => setCrop(true)}><Crop size={14} /> Crop…</Button>
              <Button size="sm" onClick={() => fileRef.current?.click()}><Replace size={14} /> Replace…</Button>
              <input ref={fileRef} type="file" hidden accept={ACCEPT} onChange={(e) => { if (e.target.files[0]) replace(e.target.files[0]); e.target.value = ''; }} />
            </div>
          </Section>
          <Section title="Caption and border">
            <Row label="Caption"><input className={FIELD} maxLength={200} value={img.caption || ''} onChange={(e) => patchImage({ caption: e.target.value })} /></Row>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={!!img.border} onChange={(e) => patchImage({ border: e.target.checked })} /> Border
              {img.border && <ColorPicker label="Border colour" value={img.borderColor} onChange={(c) => patchImage({ borderColor: c })}><span aria-hidden className="h-4 w-4 rounded border border-line" style={{ background: img.borderColor }} /></ColorPicker>}</label>
          </Section>
          <Button variant="danger" size="sm" onClick={() => chain().deleteSelection().run()}><Trash2 size={14} /> Delete image</Button>
          {crop && <CropDialog src={img.src} onClose={() => setCrop(false)} onApply={(r) => { applyImageSource(r); setCrop(false); }} />}
        </>) : <p className="text-sm text-muted">Click an image in the document to edit its size, alignment, rotation, crop, caption and border.</p>)}

        {tab === 'table' && (inTable ? (
          <Section title="Rows and columns">
            <div className="grid grid-cols-2 gap-2">
              {[['Row above', () => chain().addRowBefore().run()], ['Row below', () => chain().addRowAfter().run()], ['Column left', () => chain().addColumnBefore().run()], ['Column right', () => chain().addColumnAfter().run()],
                ['Delete row', () => chain().deleteRow().run()], ['Delete column', () => chain().deleteColumn().run()], ['Toggle header row', () => chain().toggleHeaderRow().run()]].map(([l, f]) => <Button key={l} size="sm" onMouseDown={mb} onClick={f}>{l}</Button>)}
              <Button size="sm" variant="danger" onClick={() => chain().deleteTable().run()}><Trash2 size={14} /> Delete table</Button>
            </div>
          </Section>
        ) : <p className="text-sm text-muted">Click inside a table to add or remove rows and columns.</p>)}
      </div>
    </div>
  );
}
