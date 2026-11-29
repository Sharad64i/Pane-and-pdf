import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { EditorContent, useEditor } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import Underline from '@tiptap/extension-underline';
import TextStyle from '@tiptap/extension-text-style';
import Color from '@tiptap/extension-color';
import Highlight from '@tiptap/extension-highlight';
import TextAlign from '@tiptap/extension-text-align';
import Subscript from '@tiptap/extension-subscript';
import Superscript from '@tiptap/extension-superscript';
import Link2 from '@tiptap/extension-link';
import Table from '@tiptap/extension-table';
import TableRow from '@tiptap/extension-table-row';
import TableCell from '@tiptap/extension-table-cell';
import TableHeader from '@tiptap/extension-table-header';
import { ArrowLeft, ChevronLeft, ChevronRight, Download, FileDown, PanelLeft, PanelRight, Redo2, Save, Undo2, X, ZoomIn, ZoomOut } from 'lucide-react';
import { Alert, Button, EmptyState, Spinner } from '../ui';
import { LeftPanel, RightPanel } from '../write/Panels';
import Toolbar, { Tb } from '../write/Toolbar';
import { ExportDialog, LinkDialog, TableDialog } from '../write/Dialogs';
import { HistoryBoundaries, PageBreak, Pagination, ParagraphExtras, ResizableImage, TextStyleExtras, TrailingParagraph, paginationKey } from '../write/extensions';
import { exportDocPdf } from '../write/exportPdf';
import { ACCEPT, readImageFile } from '../write/images';
import { PAGE_GAP_PX, PX, countWords, hfItems, mergeSettings, pageDims } from '../write/pageSettings';
import { getWriteDoc, patchWriteMeta, saveWriteDoc } from '../write/store';
import { useTask } from '../hooks/useTask';
import { downloadBlob } from '../lib/download';
import { pdfName } from '../lib/format';
import { pdfOps } from '../services/pdf/engine';
import { loadPdf } from '../services/pdf/pdfjs';
import { saveResultPdf } from '../services/documents';
import { getDocumentMeta, renameDocument, replaceDocumentBlob } from '../services/storage/storageService';
import '../styles/write.css';

const ZOOMS = ['fit', '0.5', '0.75', '1', '1.25', '1.5', '2'];
const isImg = (f) => /^image\/(png|jpeg|webp|gif)$/.test(f.type);

function Sheets({ pages, dims, settings }) {
  return Array.from({ length: pages }, (_, i) => (
    <div key={i} className="wsheet" style={{ top: i * (dims.hPx + PAGE_GAP_PX), width: dims.wPx, height: dims.hPx, background: settings.background }}>
      {settings.border.on && <div style={{ position: 'absolute', inset: 18 * PX, border: `${settings.border.width}px solid ${settings.border.color}` }} />}
      {hfItems(settings, dims, i + 1, pages).map((it, k) => (
        <div key={k} className="wsheet-text" style={{ top: (dims.hPt - it.y - 7.5) * PX, left: dims.ml * PX, width: dims.contentWPt * PX, textAlign: it.align }}>{it.text}</div>
      ))}
    </div>
  ));
}

function Shell({ id, data }) {
  const [title, setTitle] = useState(data.meta.title);
  const [settings, setSettings] = useState(() => mergeSettings(data.settings));
  const [pagesInfo, setPagesInfo] = useState({ pages: 1, pageMap: {} });
  const [zoomMode, setZoomMode] = useState('fit');
  const [current, setCurrent] = useState(1);
  const [status, setStatus] = useState('saved');
  const [savedAt, setSavedAt] = useState(data.meta.updatedAt);
  const [dialog, setDialog] = useState(null);
  const [painter, setPainter] = useState(null);
  const [notice, setNotice] = useState('');
  const [drawer, setDrawer] = useState(null);
  const [boxW, setBoxW] = useState(900);
  const [exportMsg, setExportMsg] = useState({ note: '', ok: '' });

  const exp = useTask();
  const scroller = useRef(null), imgPicker = useRef(null), timer = useRef(0), dirty = useRef(false);
  const settingsRef = useRef(settings), titleRef = useRef(title), pdfIdRef = useRef(data.meta.pdfId), editorRef = useRef(null), actions = useRef({}), firstRun = useRef(true);
  settingsRef.current = settings; titleRef.current = title;
  const dims = useMemo(() => pageDims(settings), [settings]);
  const dimsRef = useRef(dims); dimsRef.current = dims;

  const editor = useEditor({
    extensions: [
      StarterKit.configure({ heading: { levels: [1, 2, 3, 4] } }),
      Underline, TextStyle, Color, Highlight.configure({ multicolor: true }),
      TextAlign.configure({ types: ['heading', 'paragraph'] }), Subscript, Superscript,
      Link2.configure({ openOnClick: false, autolink: true, protocols: ['mailto', 'tel'] }),
      ResizableImage, Table.configure({ resizable: false }), TableRow, TableCell, TableHeader,
      TextStyleExtras, ParagraphExtras, PageBreak, TrailingParagraph, HistoryBoundaries,
      Pagination.configure({ getSettings: () => settingsRef.current, onChange: setPagesInfo }),
    ],
    content: data.json,
    editorProps: {
      attributes: { class: 'wdoc', spellcheck: 'true', 'aria-label': 'Document text', role: 'textbox', 'aria-multiline': 'true' },
      handlePaste: (_v, e) => {
        const files = Array.from(e.clipboardData?.files || []).filter(isImg);
        if (!files.length) return false; // text and formatted content are handled by the editor itself
        e.preventDefault(); actions.current.insertImages(files); return true;
      },
      handleDrop: (view, e, _s, moved) => {
        const files = Array.from(e.dataTransfer?.files || []);
        if (moved || !files.length) return false;
        e.preventDefault();
        const imgs = files.filter(isImg);
        if (!imgs.length) { setNotice('Only PNG, JPEG, WebP and GIF images can be dropped into the document.'); return true; }
        const at = view.posAtCoords({ left: e.clientX, top: e.clientY });
        if (at) editorRef.current?.commands.setTextSelection(at.pos);
        actions.current.insertImages(imgs); return true;
      },
      handleKeyDown: (_v, e) => {
        const mod = e.ctrlKey || e.metaKey;
        if (mod && e.key.toLowerCase() === 's') { e.preventDefault(); actions.current.save(); return true; }
        if (mod && e.key.toLowerCase() === 'k') { e.preventDefault(); setDialog('link'); return true; }
        return false;
      },
    },
    onUpdate: () => actions.current.touch(),
  });
  editorRef.current = editor;

  // ------------------------------------------------------------ autosave
  const save = useCallback(async () => {
    clearTimeout(timer.current);
    const ed = editorRef.current; if (!ed) return;
    setStatus('saving');
    try {
      const meta = await saveWriteDoc(id, { json: ed.getJSON(), settings: settingsRef.current, words: countWords(ed.getText()), title: titleRef.current.trim() || 'Untitled document' });
      dirty.current = false; setSavedAt(meta.updatedAt); setStatus('saved');
    } catch (e) { setStatus('error'); setNotice(`Could not save: ${e.message}`); }
  }, [id]);
  const touch = useCallback(() => { dirty.current = true; setStatus('dirty'); clearTimeout(timer.current); timer.current = setTimeout(() => actions.current.save(), 800); }, []);
  actions.current.save = save; actions.current.touch = touch;

  useEffect(() => { if (firstRun.current) { firstRun.current = false; return; } touch(); }, [title, settings, touch]);
  useEffect(() => {
    const flush = () => { if (dirty.current) actions.current.save(); };
    const vis = () => { if (document.visibilityState === 'hidden') flush(); };
    document.addEventListener('visibilitychange', vis); window.addEventListener('pagehide', flush);
    return () => { document.removeEventListener('visibilitychange', vis); window.removeEventListener('pagehide', flush); flush(); };
  }, []);
  useEffect(() => { // page size / margins changed: re-run pagination
    if (editor) editor.view.dispatch(editor.state.tr.setMeta(paginationKey, { recompute: true }));
  }, [editor, settings.size, settings.orientation, settings.customW, settings.customH, settings.margins]);

  // ------------------------------------------------------------ zoom and page navigation
  useEffect(() => {
    const el = scroller.current; if (!el) return undefined;
    const ro = new ResizeObserver(() => setBoxW(el.clientWidth)); ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const fit = Math.min(1, Math.max(0.3, (boxW - 48) / dims.wPx));
  const zoom = zoomMode === 'fit' ? fit : Number(zoomMode);
  const pages = pagesInfo.pages;
  const totalH = pages * dims.hPx + (pages - 1) * PAGE_GAP_PX;
  const goPage = useCallback((n) => { const p = Math.max(1, Math.min(pages, n)); scroller.current?.scrollTo({ top: (p - 1) * (dims.hPx + PAGE_GAP_PX) * zoom, behavior: 'smooth' }); }, [pages, dims.hPx, zoom]);
  const onScroll = (e) => { const t = e.currentTarget; setCurrent(Math.min(pages, Math.max(1, Math.floor((t.scrollTop + t.clientHeight / 3) / ((dims.hPx + PAGE_GAP_PX) * zoom)) + 1))); };
  const stepZoom = (d) => { const z = Math.min(2, Math.max(0.5, Math.round((zoom + d) * 100) / 100)); setZoomMode(String(z)); };

  // format painter: apply the copied marks to the next selection made with the mouse
  const onCanvasMouseUp = () => {
    if (!painter || !editor || editor.state.selection.empty) return;
    const c = editor.chain().focus().unsetAllMarks();
    painter.forEach((m) => c.setMark(m.name, m.attrs));
    c.run(); setPainter(null);
  };

  // ------------------------------------------------------------ inserting things
  const insertImages = async (files) => {
    for (const f of files) {
      try {
        const r = await readImageFile(f), d = dimsRef.current;
        const natural = Math.round(((r.width * 0.75) / d.contentWPt) * 100), maxW = Math.floor((d.contentHPt / r.ratio / d.contentWPt) * 100);
        editorRef.current.chain().focus().insertContent({ type: 'image', attrs: { src: r.src, ratio: r.ratio, width: Math.max(5, Math.min(natural, maxW, 100)) } }).run();
      } catch (e) { setNotice(e.message); }
    }
  };
  actions.current.insertImages = insertImages;

  const applyLink = (href, text) => {
    const c = editor.chain().focus();
    if (editor.state.selection.empty && !editor.isActive('link')) c.insertContent({ type: 'text', text, marks: [{ type: 'link', attrs: { href } }] }).run();
    else c.extendMarkRange('link').setLink({ href }).run();
    setDialog(null);
  };

  // ------------------------------------------------------------ export
  const makePdf = async ({ quality, pages: pick }, p) => {
    const { blob, replaced } = await exportDocPdf(editor, settingsRef.current, { quality, title: titleRef.current }, p);
    setExportMsg({ ok: '', note: replaced ? `${replaced} character${replaced === 1 ? '' : 's'} the built-in PDF fonts cannot draw (emoji, symbols, non-Latin scripts) ${replaced === 1 ? 'was' : 'were'} replaced with “?”.` : '' });
    if (!pick) return blob;
    const pdf = await loadPdf(blob); const total = pdf.numPages; pdf.destroy();
    const bad = pick.find((i) => i >= total);
    if (bad !== undefined) throw new Error(`Page ${bad + 1} does not exist: the exported PDF has ${total} page${total === 1 ? '' : 's'}.`);
    return pdfOps.organize(blob, pick.map((index) => ({ index, rotate: 0 })));
  };
  const toLibrary = (opts) => exp.run(async (p) => {
    const blob = await makePdf(opts, p);
    const pdf = await loadPdf(blob); const pageCount = pdf.numPages; pdf.destroy();
    const name = pdfName(opts.pages ? `${titleRef.current} (selected pages)` : titleRef.current || 'document');
    if (opts.pages) await saveResultPdf(blob, name, 'write');
    else if (pdfIdRef.current && await getDocumentMeta(pdfIdRef.current)) { await replaceDocumentBlob(pdfIdRef.current, blob, { label: 'Exported from Write', pageCount }); await renameDocument(pdfIdRef.current, name); }
    else { const m = await saveResultPdf(blob, name, 'write'); pdfIdRef.current = m.id; await patchWriteMeta(id, { pdfId: m.id }); }
    p(1); setExportMsg((o) => ({ ...o, ok: `Saved to your Library as ${name} (${pageCount} page${pageCount === 1 ? '' : 's'}).` }));
  });
  const download = (opts) => exp.run(async (p) => {
    const blob = await makePdf(opts, p);
    downloadBlob(blob, pdfName(opts.pages ? `${titleRef.current} (selected pages)` : titleRef.current || 'document'));
    p(1); setExportMsg((o) => ({ ...o, ok: 'Your download has started.' }));
  });
  const quickDownload = async () => { await download({ quality: 'standard', pages: null }); };
  useEffect(() => { if (exp.error && dialog !== 'export') setNotice(exp.error); }, [exp.error, dialog]);

  if (!editor) return <div className="p-8"><Spinner /></div>;
  const statusText = { saving: 'Saving…', dirty: 'Unsaved changes', error: 'Save failed', saved: `Saved ${new Date(savedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}` }[status];
  const panel = (side) => `${drawer === side ? 'fixed inset-y-0 z-40 flex shadow-2xl' : 'hidden'} ${side === 'left' ? 'left-0' : 'right-0'} w-72 shrink-0 flex-col border-line bg-surface ${side === 'left' ? 'border-r lg:flex' : 'border-l lg:flex'} lg:static lg:z-auto lg:shadow-none ${side === 'right' ? 'xl:w-80' : ''}`;
  const cssVars = { '--ch': `${dims.contentHPt * PX}px`, '--pw': `${dims.wPx}px`, '--ph': `${dims.hPx}px`, '--mt': `${dims.mt * PX}px`, '--mb': `${dims.mb * PX}px`, '--ml': `${dims.ml * PX}px`, '--mr': `${dims.mr * PX}px` };

  return (
    <div className="-mx-4 -my-8 flex h-[calc(100dvh-62px)] min-h-[520px] flex-col bg-bg md:-mx-10">
      <header className="flex flex-wrap items-center gap-2 border-b border-line bg-surface px-3 py-2">
        <Link to="/write" aria-label="All documents" title="All documents" className="inline-flex rounded-ui p-2 text-muted hover:bg-surface-2"><ArrowLeft size={18} /></Link>
        <input aria-label="Document title" value={title} maxLength={120} onChange={(e) => setTitle(e.target.value)} onBlur={() => { if (!title.trim()) setTitle('Untitled document'); }}
          className="min-w-[8rem] max-w-md flex-1 rounded-ui border border-transparent bg-transparent px-2 py-1 font-display text-base font-semibold hover:border-line focus:border-line" />
        <span role="status" className={`text-xs ${status === 'error' ? 'text-danger' : 'text-muted'}`}>{statusText}</span>
        <div className="ml-auto flex flex-wrap items-center gap-1">
          <Button size="icon" variant="ghost" className="lg:hidden" aria-label="Outline, pages and insert" onClick={() => setDrawer(drawer === 'left' ? null : 'left')}><PanelLeft size={18} /></Button>
          <Button size="icon" variant="ghost" className="lg:hidden" aria-label="Text, page and image properties" onClick={() => setDrawer(drawer === 'right' ? null : 'right')}><PanelRight size={18} /></Button>
          <Tb label="Undo (Ctrl+Z)" disabled={!editor.can().undo()} onClick={() => editor.chain().focus().undo().run()}><Undo2 size={16} /></Tb>
          <Tb label="Redo (Ctrl+Y)" disabled={!editor.can().redo()} onClick={() => editor.chain().focus().redo().run()}><Redo2 size={16} /></Tb>
          <Button onClick={save} disabled={status === 'saving'}><Save size={16} /> Save</Button>
          <Button onClick={quickDownload} disabled={exp.busy}>{exp.busy ? <Spinner /> : <Download size={16} />} Download</Button>
          <Button variant="primary" onClick={() => { setExportMsg({ note: '', ok: '' }); setDialog('export'); }}><FileDown size={16} /> Export PDF</Button>
        </div>
      </header>
      <Toolbar editor={editor} painter={painter} onPainter={setPainter} onLink={() => setDialog('link')} onTable={() => setDialog('table')} onImage={() => imgPicker.current?.click()} />
      <input ref={imgPicker} type="file" hidden multiple accept={ACCEPT} onChange={(e) => { insertImages(Array.from(e.target.files || [])); e.target.value = ''; }} />
      {notice && <div className="px-3 pt-2"><Alert tone="danger"><span className="flex items-start justify-between gap-3">{notice}<button type="button" aria-label="Dismiss" onClick={() => setNotice('')}><X size={14} /></button></span></Alert></div>}

      <div className="relative flex min-h-0 flex-1">
        {drawer && <button type="button" aria-label="Close panel" className="fixed inset-0 z-30 bg-black/30 lg:hidden" onClick={() => setDrawer(null)} />}
        <aside className={panel('left')} aria-label="Document navigation"><LeftPanel editor={editor} pagesInfo={pagesInfo} onLink={() => setDialog('link')} onTable={() => setDialog('table')} onImage={() => imgPicker.current?.click()} onGoPage={goPage} /></aside>

        <section ref={scroller} onScroll={onScroll} onMouseUp={onCanvasMouseUp} aria-label="Document canvas" className={`min-w-0 flex-1 overflow-auto bg-surface-2 ${painter ? 'cursor-copy' : ''}`}>
          <div className="mx-auto my-6" style={{ width: dims.wPx * zoom, height: totalH * zoom }}>
            <div style={{ ...cssVars, width: dims.wPx, height: totalH, transform: `scale(${zoom})`, transformOrigin: '0 0', position: 'relative' }}>
              <Sheets pages={pages} dims={dims} settings={settings} />
              <EditorContent editor={editor} />
            </div>
          </div>
        </section>

        <aside className={panel('right')} aria-label="Properties"><RightPanel editor={editor} settings={settings} dims={dims} onSettings={(patch) => setSettings((s) => mergeSettings({ ...s, ...patch }))} onLink={() => setDialog('link')} setNotice={setNotice} /></aside>
      </div>

      <footer className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-line bg-surface px-3 py-1.5 text-xs text-muted">
        <span className="flex items-center gap-1">
          <button type="button" aria-label="Previous page" className="rounded p-1 hover:bg-surface-2" disabled={current <= 1} onClick={() => goPage(current - 1)}><ChevronLeft size={14} /></button>
          Page {current} of {pages}
          <button type="button" aria-label="Next page" className="rounded p-1 hover:bg-surface-2" disabled={current >= pages} onClick={() => goPage(current + 1)}><ChevronRight size={14} /></button>
        </span>
        <span>{countWords(editor.getText())} words</span>
        <span className="ml-auto flex items-center gap-1">
          <button type="button" aria-label="Zoom out" className="rounded p-1 hover:bg-surface-2" onClick={() => stepZoom(-0.1)}><ZoomOut size={14} /></button>
          <select aria-label="Zoom" className="rounded border border-line bg-surface px-1 py-0.5" value={ZOOMS.includes(zoomMode) ? zoomMode : ''} onChange={(e) => setZoomMode(e.target.value)}>
            {!ZOOMS.includes(zoomMode) && <option value="">{Math.round(zoom * 100)}%</option>}
            {ZOOMS.map((z) => <option key={z} value={z}>{z === 'fit' ? `Fit width (${Math.round(fit * 100)}%)` : `${Math.round(+z * 100)}%`}</option>)}
          </select>
          <button type="button" aria-label="Zoom in" className="rounded p-1 hover:bg-surface-2" onClick={() => stepZoom(0.1)}><ZoomIn size={14} /></button>
        </span>
      </footer>

      {dialog === 'link' && <LinkDialog initialHref={editor.getAttributes('link').href} hasSelection={!editor.state.selection.empty} onApply={applyLink} onClose={() => setDialog(null)}
        onRemove={() => { editor.chain().focus().extendMarkRange('link').unsetLink().run(); setDialog(null); }} />}
      {dialog === 'table' && <TableDialog onClose={() => setDialog(null)} onApply={(o) => { editor.chain().focus().insertTable(o).run(); setDialog(null); }} />}
      {dialog === 'export' && <ExportDialog initial={{ quality: 'standard' }} totalPages={pages} busy={exp.busy} progress={exp.progress} error={exp.error} notice={exportMsg.note} result={exportMsg.ok}
        onSave={(o) => { setExportMsg((m) => ({ ...m, ok: '' })); toLibrary(o); }} onDownload={(o) => { setExportMsg((m) => ({ ...m, ok: '' })); download(o); }} onClose={() => setDialog(null)} />}
    </div>
  );
}

export default function WriteEditor() {
  const { id } = useParams();
  const [state, setState] = useState({ status: 'loading' });
  useEffect(() => {
    let dead = false;
    setState({ status: 'loading' });
    getWriteDoc(id).then((d) => { if (!dead) setState(d ? { status: 'ready', data: d } : { status: 'missing' }); })
      .catch((e) => { if (!dead) setState({ status: 'error', message: e.message }); });
    return () => { dead = true; };
  }, [id]);
  if (state.status === 'loading') return <div className="p-8"><Spinner /></div>;
  if (state.status !== 'ready') {
    return (
      <div className="mx-auto max-w-xl space-y-4">
        {state.status === 'error' ? <Alert>{state.message}</Alert> : <EmptyState title="Document not found">It may have been deleted, or it was created in another browser.</EmptyState>}
        <Link to="/write"><Button>Back to documents</Button></Link>
      </div>
    );
  }
  return <Shell key={id} id={id} data={state.data} />;
}
