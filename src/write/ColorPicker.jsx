import { useEffect, useRef, useState } from 'react';

export const PRESETS = ['#000000', '#434343', '#666666', '#999999', '#cccccc', '#ffffff', '#dc2626', '#ea580c', '#f59e0b', '#16a34a', '#0e6b5c', '#0891b2', '#2563eb', '#7c3aed', '#db2777', '#fecaca', '#fed7aa', '#fef08a', '#bbf7d0', '#bfdbfe', '#ddd6fe', '#fbcfe8'];
const HEX = /^#([0-9a-f]{6})$/i;
const toHex = (r, g, b) => `#${[r, g, b].map((n) => Math.max(0, Math.min(255, Math.round(+n || 0))).toString(16).padStart(2, '0')).join('')}`;
const expand = (v) => { const s = v.trim().replace(/^#?/, '#'); return /^#[0-9a-f]{3}$/i.test(s) ? `#${[...s.slice(1)].map((c) => c + c).join('')}` : s; };

/** Button + popover: preset swatches, native colour input, HEX field and RGB fields. */
export default function ColorPicker({ label, value, onChange, onClear, clearLabel = 'No colour', children, fallback = '#000000' }) {
  const [open, setOpen] = useState(false);
  const [hex, setHex] = useState(value || fallback);
  const root = useRef(null);
  const cur = HEX.test(value || '') ? value : fallback;
  useEffect(() => { setHex(cur); }, [cur, open]);
  useEffect(() => {
    if (!open) return undefined;
    const away = (e) => { if (!root.current?.contains(e.target)) setOpen(false); };
    const esc = (e) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', away); document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('mousedown', away); document.removeEventListener('keydown', esc); };
  }, [open]);

  const apply = (c) => { const v = expand(c); if (HEX.test(v)) onChange(v.toLowerCase()); };
  const rgb = HEX.test(hex) ? [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) : [0, 0, 0];
  const field = 'w-full rounded-ui border border-line bg-surface px-2 py-1 text-sm';

  return (
    <div ref={root} className="relative">
      <button type="button" aria-label={label} title={label} aria-expanded={open} onMouseDown={(e) => e.preventDefault()} onClick={() => setOpen((o) => !o)}
        className="relative inline-flex h-9 w-9 items-center justify-center rounded-ui text-muted hover:bg-surface-2 hover:text-fg">
        {children}
        <span aria-hidden className="absolute bottom-1 left-2 right-2 h-[3px] rounded" style={{ background: value || 'transparent', outline: value ? 'none' : '1px dashed rgb(var(--c-line))' }} />
      </button>
      {open && (
        <div role="dialog" aria-label={label} className="absolute left-0 top-10 z-40 w-60 rounded-ui border border-line bg-surface p-3 shadow-lg" onMouseDown={(e) => { if (!/INPUT/.test(e.target.tagName)) e.preventDefault(); }}>
          <div className="grid grid-cols-6 gap-1.5">
            {PRESETS.map((c) => (
              <button key={c} type="button" aria-label={c} title={c} onClick={() => { apply(c); setOpen(false); }}
                className={`h-6 w-6 rounded border ${c.toLowerCase() === (value || '').toLowerCase() ? 'ring-2 ring-brand' : 'border-line'}`} style={{ background: c }} />
            ))}
          </div>
          <div className="mt-3 flex items-center gap-2">
            <input type="color" aria-label="Pick a custom colour" value={cur} onChange={(e) => { setHex(e.target.value); apply(e.target.value); }} className="h-8 w-10 cursor-pointer rounded border border-line bg-surface p-0.5" />
            <label className="flex-1 text-xs text-muted">HEX
              <input aria-label="HEX colour code" className={field} value={hex} maxLength={7} onChange={(e) => { setHex(e.target.value); const v = expand(e.target.value); if (HEX.test(v)) onChange(v.toLowerCase()); }} />
            </label>
          </div>
          <div className="mt-2 grid grid-cols-3 gap-2 text-xs text-muted">
            {['R', 'G', 'B'].map((ch, i) => (
              <label key={ch}>{ch}
                <input aria-label={`${ch} value`} type="number" min={0} max={255} className={field} value={rgb[i]}
                  onChange={(e) => { const next = [...rgb]; next[i] = e.target.value; const h = toHex(...next); setHex(h); onChange(h); }} />
              </label>
            ))}
          </div>
          {onClear && <button type="button" className="mt-3 w-full rounded-ui border border-line px-2 py-1 text-sm hover:bg-surface-2" onClick={() => { onClear(); setOpen(false); }}>{clearLabel}</button>}
        </div>
      )}
    </div>
  );
}
