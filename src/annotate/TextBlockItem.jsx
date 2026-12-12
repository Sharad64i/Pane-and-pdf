import { useEffect, useLayoutEffect, useRef } from 'react';
import { HANDLE_R, ROTATE_OFFSET, SNAP_ANGLE, cssFontFamily, resizeBlockFromCorner } from './model';
import { sanitizeRichHtml } from './sanitizeRichText';

const HANDLE_CURSORS = { nw: 'nwse-resize', se: 'nwse-resize', ne: 'nesw-resize', sw: 'nesw-resize' };

export default function TextBlockItem({
  item, pageW, pageH, selected, editing,
  onSelect, onStartEdit, onCommit, onChange, onSnap,
}) {
  const boxRef = useRef(null);
  const contentRef = useRef(null);
  const gesture = useRef(null);

  const w = item.w * pageW;
  const h = item.h * pageH;
  const baseWpx = item.baseW * pageW;
  const baseHpx = item.baseH * pageH;
  const scale = item.scale || 1;

  const measure = () => {
    const el = contentRef.current;
    if (!el) return;
    const needed = Math.max(24, el.scrollHeight);
    const baseH = needed / pageH;
    if (Math.abs(baseH - (item.baseH || 0)) > 0.002) {
      onChange({ baseH, h: baseH * (item.scale || 1) });
    }
  };

  useLayoutEffect(() => { measure(); });

  // Seed content when entering edit mode.
  useEffect(() => {
    const el = contentRef.current;
    if (!el) return;
    if (editing) {
      el.innerHTML = item.html || '<p><br></p>';
      el.focus();
      try {
        const r = document.createRange();
        r.selectNodeContents(el);
        r.collapse(false);
        const sel = window.getSelection();
        sel.removeAllRanges();
        sel.addRange(r);
      } catch {}
    }
  // only when editing toggles on
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editing]);

  // When not editing, keep DOM in sync with item.html (undo/redo).
  useEffect(() => {
    const el = contentRef.current;
    if (!el || editing) return;
    if (el.innerHTML !== item.html) el.innerHTML = item.html || '<p><br></p>';
  }, [item.html, editing]);

  const pt = (e) => {
    const host = boxRef.current?.parentElement;
    if (!host) return { x: 0, y: 0 };
    const r = host.getBoundingClientRect();
    return { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height };
  };

  const startGesture = (e, mode, corner) => {
    if (editing) return;
    e.stopPropagation();
    e.preventDefault();
    onSelect();
    onSnap();
    gesture.current = { mode, corner, start: pt(e), origin: { ...item }, pointerId: e.pointerId, moved: false };
    boxRef.current?.setPointerCapture?.(e.pointerId);
  };

  const onPointerMove = (e) => {
    const g = gesture.current;
    if (!g) return;
    const p = pt(e);
    const dx = p.x - g.start.x;
    const dy = p.y - g.start.y;
    if (Math.abs(dx) + Math.abs(dy) < 0.0005 && !g.moved) return;
    g.moved = true;

    if (g.mode === 'move') {
      onChange({ x: g.origin.x + dx, y: g.origin.y + dy }, true);
    } else if (g.mode === 'resize') {
      const rad = -(g.origin.rotation || 0) * Math.PI / 180;
      const cos = Math.cos(rad), sin = Math.sin(rad);
      const ldx = dx * cos - dy * sin;
      const ldy = dx * sin + dy * cos;
      const next = resizeBlockFromCorner(g.origin, g.corner, ldx, ldy);
      onChange({ x: next.x, y: next.y, w: next.w, h: next.h, scale: next.scale }, true);
    } else if (g.mode === 'rotate') {
      const cx = g.origin.x + g.origin.w / 2;
      const cy = g.origin.y + g.origin.h / 2;
      let rot = Math.atan2(p.y - cy, p.x - cx) * 180 / Math.PI + 90;
      if (e.shiftKey) rot = Math.round(rot / SNAP_ANGLE) * SNAP_ANGLE;
      rot = ((rot % 360) + 540) % 360 - 180;
      onChange({ rotation: rot }, true);
    }
  };

  const onPointerUp = (e) => {
    if (!gesture.current) return;
    gesture.current = null;
    try { boxRef.current?.releasePointerCapture?.(e.pointerId); } catch {}
  };

  const onInput = () => {
    const el = contentRef.current;
    if (!el) return;
    // live update html (no snap per keystroke; snap happened on edit start)
    onChange({ html: el.innerHTML });
    requestAnimationFrame(measure);
  };

  const onPaste = (e) => {
    e.preventDefault();
    const cd = e.clipboardData;
    const html = cd?.getData('text/html');
    const plain = cd?.getData('text/plain') || '';
    let insert = '';
    if (html) insert = sanitizeRichHtml(html);
    if (!insert && plain) insert = plain.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/\n/g,'<br>');
    if (!insert) return;
    document.execCommand('insertHTML', false, insert);
    onInput();
  };

  const onKeyDown = (e) => {
    if (e.key === 'Escape') { e.preventDefault(); e.currentTarget.blur(); }
    if (e.key === 'Delete' || e.key === 'Backspace') e.stopPropagation();
    if ((e.ctrlKey || e.metaKey) && ['b','i','u','a','c','x','v','z','y'].includes(e.key.toLowerCase())) {
      e.stopPropagation();
    }
  };

  const stop = (e) => e.stopPropagation();

  const frameStyle = {
    position: 'absolute',
    left: item.x * pageW,
    top: item.y * pageH,
    width: w,
    height: h,
    transform: `rotate(${item.rotation || 0}deg)`,
    transformOrigin: 'center center',
    cursor: editing ? 'text' : 'move',
    touchAction: 'none',
    boxSizing: 'border-box',
  };

  const contentStyle = {
    width: baseWpx,
    minHeight: baseHpx,
    transform: `scale(${scale})`,
    transformOrigin: 'top left',
    padding: (item.style?.padding ?? 8),
    boxSizing: 'border-box',
    color: item.style?.color || '#111827',
    fontFamily: cssFontFamily(item.style?.fontFamily),
    fontSize: (item.style?.fontSize || 16),
    lineHeight: item.style?.lineHeight || 1.35,
    textAlign: item.style?.align || 'left',
    overflow: 'visible',
    outline: 'none',
    whiteSpace: 'normal',
    wordBreak: 'break-word',
    background: 'transparent',
  };

  const borderColor = '#7c3aed';
  const handleCommon = {
    position: 'absolute',
    width: HANDLE_R * 2,
    height: HANDLE_R * 2,
    borderRadius: '50%',
    background: '#fff',
    border: `2px solid ${borderColor}`,
    boxSizing: 'border-box',
    zIndex: 5,
    touchAction: 'none',
  };

  const corners = {
    nw: { left: -HANDLE_R, top: -HANDLE_R, cursor: HANDLE_CURSORS.nw },
    ne: { right: -HANDLE_R, top: -HANDLE_R, cursor: HANDLE_CURSORS.ne },
    sw: { left: -HANDLE_R, bottom: -HANDLE_R, cursor: HANDLE_CURSORS.sw },
    se: { right: -HANDLE_R, bottom: -HANDLE_R, cursor: HANDLE_CURSORS.se },
  };

  return (
    <div
      ref={boxRef}
      style={frameStyle}
      onPointerDown={(e) => { if (e.button !== 0) return; startGesture(e, 'move'); }}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      onDoubleClick={(e) => { e.stopPropagation(); onStartEdit(); }}
      onClick={stop}
    >
      <div
        ref={contentRef}
        className="annot-text-block-content"
        contentEditable={editing}
        suppressContentEditableWarning
        style={contentStyle}
        onPointerDown={(e) => { if (editing) e.stopPropagation(); }}
        onInput={editing ? onInput : undefined}
        onBlur={editing ? () => { const html = contentRef.current?.innerHTML || ''; onCommit(sanitizeRichHtml(html) || '<p><br></p>'); } : undefined}
        onPaste={editing ? onPaste : undefined}
        onKeyDown={editing ? onKeyDown : undefined}
      />
      {selected && !editing && (
        <div style={{ position: 'absolute', inset: 0, border: `1px solid ${borderColor}`, pointerEvents: 'none', boxSizing: 'border-box' }} />
      )}
      {selected && (
        <>
          <div
            style={{ position: 'absolute', left: '50%', top: -ROTATE_OFFSET, transform: 'translateX(-50%)', display: 'flex', flexDirection: 'column', alignItems: 'center', zIndex: 6, cursor: 'grab', touchAction: 'none' }}
            onPointerDown={(e) => { if (e.button !== 0) return; startGesture(e, 'rotate'); }}
          >
            <div style={{ width: HANDLE_R * 2, height: HANDLE_R * 2, borderRadius: '50%', background: '#fff', border: `2px solid ${borderColor}`, boxSizing: 'border-box' }} />
            <div style={{ width: 1, height: Math.max(8, ROTATE_OFFSET - HANDLE_R * 2), background: borderColor }} />
          </div>
          {Object.entries(corners).map(([corner, pos]) => (
            <div key={corner}
              style={{ ...handleCommon, ...pos }}
              onPointerDown={(e) => { if (e.button !== 0) return; startGesture(e, 'resize', corner); }}
            />
          ))}
        </>
      )}
      {editing && (
        <div style={{ position: 'absolute', inset: 0, border: `1px solid ${borderColor}`, pointerEvents: 'none', boxSizing: 'border-box' }} />
      )}
    </div>
  );
}
