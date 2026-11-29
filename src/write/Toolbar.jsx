import { useEffect, useState } from 'react';
import {
  AlignCenter, AlignJustify, AlignLeft, AlignRight, Baseline, Bold, Highlighter, ImagePlus, Indent, Italic, Link2, List, ListOrdered,
  Outdent, PaintRoller, Redo2, RemoveFormatting, Strikethrough, Subscript, Superscript, Table, Underline, Undo2,
} from 'lucide-react';
import ColorPicker from './ColorPicker';
import { FAMILIES } from './extensions';

const SELECT = 'h-9 rounded-ui border border-line bg-surface px-2 text-sm';
const SIZES = [8, 9, 10, 11, 12, 14, 16, 18, 20, 24, 28, 36, 48, 72];
const BLOCK_SIZE = { h1: 22, h2: 17, h3: 14, h4: 12, code: 10, p: 11, quote: 11 };

export function Tb({ label, active = false, onClick, disabled, children }) {
  return (
    <button type="button" aria-label={label} title={label} aria-pressed={active} disabled={disabled}
      onMouseDown={(e) => e.preventDefault()} onClick={onClick}
      className={`inline-flex h-9 w-9 items-center justify-center rounded-ui transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${active ? 'bg-brand/15 text-brand ring-1 ring-brand' : 'text-muted hover:bg-surface-2 hover:text-fg'}`}>
      {children}
    </button>
  );
}
const Sep = () => <span aria-hidden className="mx-1 hidden h-6 w-px bg-line sm:inline-block" />;

export function blockOf(editor) {
  if (editor.isActive('codeBlock')) return 'code';
  if (editor.isActive('blockquote')) return 'quote';
  for (const l of [1, 2, 3, 4]) if (editor.isActive('heading', { level: l })) return `h${l}`;
  return 'p';
}
export function setBlock(editor, v) {
  const c = () => editor.chain().focus();
  if (v === 'p') { c().setParagraph().run(); if (editor.isActive('blockquote')) c().lift('blockquote').run(); if (editor.isActive('codeBlock')) c().setParagraph().run(); }
  else if (v === 'quote') { if (!editor.isActive('blockquote')) c().setParagraph().toggleBlockquote().run(); }
  else if (v === 'code') { if (!editor.isActive('codeBlock')) c().toggleCodeBlock().run(); }
  else { if (editor.isActive('blockquote')) c().lift('blockquote').run(); c().setHeading({ level: +v.slice(1) }).run(); }
}

export default function Toolbar({ editor, painter, onPainter, onLink, onTable, onImage }) {
  const ts = editor.getAttributes('textStyle');
  const block = blockOf(editor);
  const size = ts.fontSize ?? BLOCK_SIZE[block];
  const [sizeText, setSizeText] = useState(String(size));
  useEffect(() => { setSizeText(String(size)); }, [size]);
  const chain = () => editor.chain().focus();

  const applySize = (raw, focus = true) => {
    const v = Math.round(parseFloat(raw) * 2) / 2;
    if (!Number.isFinite(v) || v < 1 || v > 400) { setSizeText(String(size)); return; }
    if (v === size && !focus) return;
    (focus ? chain() : editor.chain()).setFontSize(v).run();
  };
  const step = (d) => applySize(Math.max(1, size + d));
  const lh = editor.getAttributes('paragraph').lineHeight ?? editor.getAttributes('heading').lineHeight ?? '';
  const inList = editor.isActive('listItem');

  const clear = () => chain().unsetAllMarks().clearNodes().updateAttributes('paragraph', { lineHeight: null, spaceAfter: null, indent: 0, textAlign: null }).run();
  const togglePainter = () => {
    if (painter) { onPainter(null); return; }
    onPainter(editor.state.selection.$from.marks().map((m) => ({ name: m.type.name, attrs: m.attrs })));
  };

  return (
    <div role="toolbar" aria-label="Formatting" className="flex flex-wrap items-center gap-0.5 border-b border-line bg-surface px-2 py-1.5">
      <Tb label="Undo (Ctrl+Z)" disabled={!editor.can().undo()} onClick={() => chain().undo().run()}><Undo2 size={16} /></Tb>
      <Tb label="Redo (Ctrl+Y)" disabled={!editor.can().redo()} onClick={() => chain().redo().run()}><Redo2 size={16} /></Tb>
      <Tb label={painter ? 'Format painter on: select text to copy the format onto it' : 'Format painter: copy the format at the cursor'} active={!!painter} onClick={togglePainter}><PaintRoller size={16} /></Tb>
      <Sep />
      <select aria-label="Paragraph style" className={SELECT} value={block} onChange={(e) => setBlock(editor, e.target.value)}>
        <option value="p">Normal text</option><option value="h1">Heading 1</option><option value="h2">Heading 2</option><option value="h3">Heading 3</option><option value="h4">Heading 4</option><option value="quote">Quote</option><option value="code">Code block</option>
      </select>
      <select aria-label="Font family" className={SELECT} value={ts.fontFamily || 'sans'} onChange={(e) => chain().setFontFamily(e.target.value).run()}>
        {Object.entries(FAMILIES).map(([k, f]) => <option key={k} value={k}>{f.label}</option>)}
      </select>
      <div className="flex items-center">
        <Tb label="Decrease font size" onClick={() => step(-1)}><span aria-hidden className="text-lg leading-none">−</span></Tb>
        <input aria-label="Font size in points" list="wdoc-sizes" inputMode="decimal" className={`${SELECT} w-14 text-center`} value={sizeText}
          onChange={(e) => { setSizeText(e.target.value); if (e.nativeEvent.inputType === 'insertReplacementText') applySize(e.target.value); }}
          onBlur={(e) => applySize(e.target.value, false)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); applySize(e.currentTarget.value); } }} />
        <datalist id="wdoc-sizes">{SIZES.map((s) => <option key={s} value={s} />)}</datalist>
        <Tb label="Increase font size" onClick={() => step(1)}><span aria-hidden className="text-lg leading-none">+</span></Tb>
      </div>
      <Sep />
      <Tb label="Bold (Ctrl+B)" active={editor.isActive('bold')} onClick={() => chain().toggleBold().run()}><Bold size={16} /></Tb>
      <Tb label="Italic (Ctrl+I)" active={editor.isActive('italic')} onClick={() => chain().toggleItalic().run()}><Italic size={16} /></Tb>
      <Tb label="Underline (Ctrl+U)" active={editor.isActive('underline')} onClick={() => chain().toggleUnderline().run()}><Underline size={16} /></Tb>
      <Tb label="Strikethrough" active={editor.isActive('strike')} onClick={() => chain().toggleStrike().run()}><Strikethrough size={16} /></Tb>
      <Tb label="Superscript" active={editor.isActive('superscript')} onClick={() => chain().toggleSuperscript().run()}><Superscript size={16} /></Tb>
      <Tb label="Subscript" active={editor.isActive('subscript')} onClick={() => chain().toggleSubscript().run()}><Subscript size={16} /></Tb>
      <ColorPicker label="Text colour" value={ts.color} onChange={(c) => chain().setColor(c).run()} onClear={() => chain().unsetColor().run()} clearLabel="Automatic (black)"><Baseline size={16} /></ColorPicker>
      <ColorPicker label="Highlight / background colour" fallback="#fff59d" value={editor.getAttributes('highlight').color} onChange={(c) => chain().setHighlight({ color: c }).run()} onClear={() => chain().unsetHighlight().run()} clearLabel="No highlight"><Highlighter size={16} /></ColorPicker>
      <Tb label="Clear formatting" onClick={clear}><RemoveFormatting size={16} /></Tb>
      <Sep />
      <Tb label="Align left" active={editor.isActive({ textAlign: 'left' }) || (!editor.isActive({ textAlign: 'center' }) && !editor.isActive({ textAlign: 'right' }) && !editor.isActive({ textAlign: 'justify' }))} onClick={() => chain().setTextAlign('left').run()}><AlignLeft size={16} /></Tb>
      <Tb label="Align center" active={editor.isActive({ textAlign: 'center' })} onClick={() => chain().setTextAlign('center').run()}><AlignCenter size={16} /></Tb>
      <Tb label="Align right" active={editor.isActive({ textAlign: 'right' })} onClick={() => chain().setTextAlign('right').run()}><AlignRight size={16} /></Tb>
      <Tb label="Justify" active={editor.isActive({ textAlign: 'justify' })} onClick={() => chain().setTextAlign('justify').run()}><AlignJustify size={16} /></Tb>
      <select aria-label="Line spacing" className={SELECT} value={String(lh)} onChange={(e) => chain().setLineHeight(e.target.value ? +e.target.value : null).run()}>
        <option value="">Spacing 1.2 (default)</option>{[1, 1.15, 1.5, 2, 2.5, 3].map((v) => <option key={v} value={v}>Spacing {v}</option>)}
      </select>
      <Sep />
      <Tb label="Bulleted list" active={editor.isActive('bulletList')} onClick={() => chain().toggleBulletList().run()}><List size={16} /></Tb>
      <Tb label="Numbered list" active={editor.isActive('orderedList')} onClick={() => chain().toggleOrderedList().run()}><ListOrdered size={16} /></Tb>
      <Tb label="Decrease indent" onClick={() => (inList ? chain().liftListItem('listItem').run() : chain().changeIndent(-1).run())}><Outdent size={16} /></Tb>
      <Tb label="Increase indent" onClick={() => (inList ? chain().sinkListItem('listItem').run() : chain().changeIndent(1).run())}><Indent size={16} /></Tb>
      <Sep />
      <Tb label="Insert link (Ctrl+K)" active={editor.isActive('link')} onClick={onLink}><Link2 size={16} /></Tb>
      <Tb label="Insert image" onClick={onImage}><ImagePlus size={16} /></Tb>
      <Tb label="Insert table" onClick={onTable}><Table size={16} /></Tb>
    </div>
  );
}
