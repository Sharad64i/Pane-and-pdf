import { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { Alert, Button, ProgressBar, Spinner } from '../ui';
import { QUALITY } from './exportPdf';
import { cropImage } from './images';
import { parseRanges } from '../lib/pageRanges';

const INPUT = 'w-full rounded-ui border border-line bg-surface px-2.5 py-1.5 text-sm';

export function Modal({ title, onClose, children, wide = false }) {
  const ref = useRef(null), close = useRef(onClose);
  close.current = onClose; // the parent re-renders often; the effect below must run once per dialog, not per render
  useEffect(() => {
    const prev = document.activeElement;
    ref.current?.querySelector('input, select, button:not([data-close])')?.focus();
    const esc = (e) => { if (e.key === 'Escape') close.current(); };
    document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('keydown', esc); prev?.focus?.(); };
  }, []);
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div ref={ref} role="dialog" aria-modal="true" aria-label={title} className={`max-h-[90vh] w-full overflow-y-auto rounded-ui border border-line bg-surface p-5 shadow-xl ${wide ? 'max-w-2xl' : 'max-w-md'}`}>
        <div className="mb-4 flex items-center justify-between">
          <h2 className="font-display text-lg font-semibold">{title}</h2>
          <Button size="icon" variant="ghost" data-close aria-label="Close" onClick={onClose}><X size={16} /></Button>
        </div>
        {children}
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ links
export const KINDS = { web: 'Web address', email: 'Email address', tel: 'Phone number' };
export function hrefFrom(kind, raw) {
  const v = raw.trim();
  if (!v) throw new Error('Enter an address first.');
  if (kind === 'email') { const a = v.replace(/^mailto:/i, ''); if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(a)) throw new Error('That is not a valid email address.'); return `mailto:${a}`; }
  if (kind === 'tel') { const a = v.replace(/^tel:/i, '').replace(/[\s().-]/g, ''); if (!/^\+?\d{4,15}$/.test(a)) throw new Error('Enter a phone number (digits, optionally starting with +).'); return `tel:${a}`; }
  const withScheme = /^[a-z][a-z0-9+.-]*:/i.test(v) ? v : `https://${v}`;
  let u; try { u = new URL(withScheme); } catch { throw new Error('That is not a valid web address.'); }
  if (!/^https?:$/.test(u.protocol)) throw new Error('Only http and https links are allowed here.');
  return u.href;
}
export function kindOf(href = '') { return href.startsWith('mailto:') ? 'email' : href.startsWith('tel:') ? 'tel' : 'web'; }

export function LinkDialog({ initialHref, hasSelection, onApply, onRemove, onClose }) {
  const [kind, setKind] = useState(kindOf(initialHref));
  const [value, setValue] = useState((initialHref || '').replace(/^(mailto:|tel:)/, ''));
  const [text, setText] = useState('');
  const [err, setErr] = useState('');
  const submit = (e) => {
    e.preventDefault();
    try { if (!hasSelection && !initialHref && !text.trim()) throw new Error('Enter the text to show for the link.'); onApply(hrefFrom(kind, value), text.trim()); }
    catch (x) { setErr(x.message); }
  };
  return (
    <Modal title={initialHref ? 'Edit link' : 'Insert link'} onClose={onClose}>
      <form onSubmit={submit} className="space-y-3">
        <label className="block text-sm">Link to
          <select className={`${INPUT} mt-1`} value={kind} onChange={(e) => setKind(e.target.value)}>{Object.entries(KINDS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
        </label>
        <label className="block text-sm">{KINDS[kind]}
          <input className={`${INPUT} mt-1`} value={value} onChange={(e) => setValue(e.target.value)} placeholder={kind === 'web' ? 'example.com' : kind === 'email' ? 'name@example.com' : '+91 99999 99999'} />
        </label>
        {!hasSelection && !initialHref && <label className="block text-sm">Text to show<input className={`${INPUT} mt-1`} value={text} onChange={(e) => setText(e.target.value)} /></label>}
        {err && <Alert>{err}</Alert>}
        <div className="flex justify-between gap-2 pt-1">
          <div>{initialHref && <Button variant="danger" onClick={onRemove}>Remove link</Button>}</div>
          <div className="flex gap-2"><Button onClick={onClose}>Cancel</Button><Button variant="primary" type="submit">{initialHref ? 'Update' : 'Insert'}</Button></div>
        </div>
      </form>
    </Modal>
  );
}

// ------------------------------------------------------------------ table
export function TableDialog({ onApply, onClose }) {
  const [rows, setRows] = useState(3), [cols, setCols] = useState(3), [header, setHeader] = useState(true);
  const ok = rows >= 1 && rows <= 30 && cols >= 1 && cols <= 8;
  return (
    <Modal title="Insert table" onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); if (ok) onApply({ rows, cols, withHeaderRow: header }); }} className="space-y-3">
        <div className="grid grid-cols-2 gap-3">
          <label className="text-sm">Rows (1–30)<input type="number" min={1} max={30} className={`${INPUT} mt-1`} value={rows} onChange={(e) => setRows(+e.target.value)} /></label>
          <label className="text-sm">Columns (1–8)<input type="number" min={1} max={8} className={`${INPUT} mt-1`} value={cols} onChange={(e) => setCols(+e.target.value)} /></label>
        </div>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={header} onChange={(e) => setHeader(e.target.checked)} /> First row is a header</label>
        <div className="flex justify-end gap-2"><Button onClick={onClose}>Cancel</Button><Button variant="primary" type="submit" disabled={!ok}>Insert</Button></div>
      </form>
    </Modal>
  );
}

// ------------------------------------------------------------------ crop
export function CropDialog({ src, onApply, onClose }) {
  const [c, setC] = useState({ top: 0, bottom: 0, left: 0, right: 0 });
  const [busy, setBusy] = useState(false), [err, setErr] = useState('');
  const set = (k) => (e) => setC((o) => {
    const v = Math.min(90, Math.max(0, +e.target.value)) / 100, n = { ...o, [k]: v };
    if (n.left + n.right > 0.9) n[k] = o[k]; if (n.top + n.bottom > 0.9) n[k] = o[k];
    return n;
  });
  const apply = async () => { setBusy(true); try { onApply(await cropImage(src, c)); } catch (e) { setErr(e.message); setBusy(false); } };
  const changed = Object.values(c).some(Boolean);
  return (
    <Modal title="Crop image" onClose={onClose}>
      <div className="relative mx-auto mb-4 w-fit max-w-full overflow-hidden rounded-ui border border-line bg-surface-2">
        <img src={src} alt="Image being cropped" className="block max-h-64 max-w-full" />
        <div aria-hidden className="pointer-events-none absolute border-2 border-brand bg-brand/10" style={{ left: `${c.left * 100}%`, right: `${c.right * 100}%`, top: `${c.top * 100}%`, bottom: `${c.bottom * 100}%` }} />
      </div>
      <div className="grid grid-cols-2 gap-3">
        {[['top', 'Crop from top'], ['bottom', 'Crop from bottom'], ['left', 'Crop from left'], ['right', 'Crop from right']].map(([k, l]) => (
          <label key={k} className="text-sm">{l}: {Math.round(c[k] * 100)}%
            <input type="range" min={0} max={90} value={Math.round(c[k] * 100)} onChange={set(k)} className="mt-1 w-full" />
          </label>
        ))}
      </div>
      {err && <div className="mt-3"><Alert>{err}</Alert></div>}
      <div className="mt-4 flex justify-end gap-2"><Button onClick={onClose}>Cancel</Button><Button variant="primary" disabled={!changed || busy} onClick={apply}>{busy ? <Spinner /> : null} Apply crop</Button></div>
    </Modal>
  );
}

// ------------------------------------------------------------------ export
export function ExportDialog({ totalPages, busy, progress, error, notice, result, onSave, onDownload, onClose, initial }) {
  const [quality, setQuality] = useState(initial.quality);
  const [scope, setScope] = useState('all');
  const [range, setRange] = useState('');
  const [err, setErr] = useState('');
  const go = (fn) => {
    try { const groups = scope === 'all' ? null : parseRanges(range, totalPages).flat(); setErr(''); fn({ quality, pages: groups }); }
    catch (e) { setErr(e.message); }
  };
  return (
    <Modal title="Export PDF" onClose={onClose}>
      <div className="space-y-4">
        <fieldset>
          <legend className="mb-1 text-sm font-medium">Quality</legend>
          <div className="space-y-1.5">
            {Object.entries(QUALITY).map(([k, q]) => (
              <label key={k} className="flex cursor-pointer items-start gap-2 rounded-ui border border-line p-2 text-sm has-[:checked]:border-brand">
                <input type="radio" name="quality" checked={quality === k} onChange={() => setQuality(k)} className="mt-1" />
                <span><span className="font-medium">{q.label}</span><br /><span className="text-muted">{q.hint}</span></span>
              </label>
            ))}
          </div>
        </fieldset>
        <fieldset>
          <legend className="mb-1 text-sm font-medium">Pages ({totalPages} in this document)</legend>
          <label className="mr-4 inline-flex items-center gap-2 text-sm"><input type="radio" name="scope" checked={scope === 'all'} onChange={() => setScope('all')} /> All pages</label>
          <label className="inline-flex items-center gap-2 text-sm"><input type="radio" name="scope" checked={scope === 'some'} onChange={() => setScope('some')} /> Selected pages</label>
          {scope === 'some' && <input aria-label="Pages to export" className={`${INPUT} mt-2`} placeholder="e.g. 1-3, 5" value={range} onChange={(e) => setRange(e.target.value)} />}
        </fieldset>
        {(err || error) && <Alert>{err || error}</Alert>}
        {notice && <Alert tone="info">{notice}</Alert>}
        {busy && <ProgressBar value={progress} label="Creating PDF" />}
        {result && !busy && <Alert tone="ok">{result}</Alert>}
        <div className="flex flex-wrap justify-end gap-2">
          <Button onClick={onClose}>Close</Button>
          <Button disabled={busy} onClick={() => go(onDownload)}>Download PDF</Button>
          <Button variant="primary" disabled={busy} onClick={() => go(onSave)}>Save to Library</Button>
        </div>
      </div>
    </Modal>
  );
}
