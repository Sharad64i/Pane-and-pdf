import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  ArrowLeft,
  Bold,
  ChevronLeft,
  ChevronRight,
  Highlighter,
  Italic,
  MousePointer2,
  Pencil,
  Redo2,
  Square,
  TextCursorInput,
  Trash2,
  Type,
  Undo2,
  Underline,
  Strikethrough,
  type LucideIcon,
} from 'lucide-react';
import { Alert, Button, Spinner } from '../ui';
import PdfPage from '../components/PdfPage';
import PickDocument from '../components/PickDocument';
import { usePdfDocument, useStoredDocument } from '../hooks/usePdfDocument';
import { useTask } from '../hooks/useTask';
import { pdfOps } from '../services/pdf/engine';
import { getTextRuns, type TextRun } from '../services/pdf/textRuns';
import { sampleBoxColors } from '../lib/canvasSample';
import { loadAnnotations, saveAnnotations } from '../services/annotationPrefs';
import {
  checkQuota,
  getPref,
  replaceDocumentBlob,
  setPref,
} from '../services/storage/storageService';
import type {
  Align,
  AnnotationItem,
  EditAnnotation,
  FontFamily,
  Point2D,
  TextAnnotation,
} from '../types/annotation';

const SCALE = 1.2;
type Tool = 'select' | 'edittext' | 'text' | 'highlight' | 'rect' | 'ink';
type TextualItem = TextAnnotation | EditAnnotation;

const TOOLS: Array<[Tool, string, LucideIcon]> = [
  ['select', 'Select', MousePointer2],
  ['edittext', 'Edit existing text', TextCursorInput],
  ['text', 'Add text', Type],
  ['highlight', 'Highlight', Highlighter],
  ['rect', 'Box', Square],
  ['ink', 'Draw', Pencil],
];
const ALIGNMENTS: Array<[Align, LucideIcon]> = [
  ['left', AlignLeft],
  ['center', AlignCenter],
  ['right', AlignRight],
];
const ITEM_LABELS: Record<AnnotationItem['type'], string> = {
  edit: 'Edited text',
  text: 'Text',
  rect: 'Box',
  highlight: 'Highlight',
  ink: 'Drawing',
};
const COLORS = [
  '#e11d48', // red
  '#f97316', // orange
  '#facc15', // yellow
  '#16a34a', // green
  '#14b8a6', // teal
  '#2563eb', // blue
  '#7c3aed', // purple
  '#ec4899', // pink
  '#111827', // black
  '#6b7280', // grey
  '#ffffff', // white
];
const CSS_FAMILY: Record<FontFamily, string> = {
  sans: 'Helvetica, Arial, sans-serif',
  serif: '"Times New Roman", Times, serif',
  mono: '"Courier New", Courier, monospace',
};
const SAFE =
  /^[\u0020-\u007E\u00A0-\u00FF\u2018\u2019\u201C\u201D\u2013\u2014\u2026\u2022\u20AC]*$/; // what the built-in PDF fonts can draw

interface DraftBox {
  page: number;
  type: 'highlight' | 'rect';
  color: string;
  x: number;
  y: number;
  w: number;
  h: number;
  ox: number;
  oy: number;
}
interface DraftInk {
  page: number;
  type: 'ink';
  color: string;
  points: Point2D[];
}
type DraftItem = DraftBox | DraftInk;
type DrawnItem = AnnotationItem | DraftItem;

interface DragState {
  id: number;
  mode: 'move' | 'resize';
  start: Point2D;
  orig: AnnotationItem;
  snapped: boolean;
}

export default function Annotate() {
  const { id } = useParams();
  return id ? (
    <Editor key={id} id={id} />
  ) : (
    <PickDocument
      title="Annotate"
      description="Edit existing text, add text, highlights, boxes and drawings."
      toolPath="/annotate"
    />
  );
}

function Editor({ id }: { id: string }) {
  const nav = useNavigate();
  const { meta, blob, error: storeErr } = useStoredDocument(id);
  const [base, setBase] = useState<Blob | null>(null); // the PDF WITHOUT our marks; annotations are re-applied to it on every save
  const [items, setItems] = useState<AnnotationItem[]>([]); // coordinates normalised 0..1 from top-left
  const { pdf, error: pdfErr } = usePdfDocument(base);
  const [page, setPage] = useState(0);
  const [tool, setTool] = useState<Tool>('select');
  const [color, setColor] = useState('#e11d48');
  const [sel, setSel] = useState<number | null>(null);
  const [selectedRun, setSelectedRun] = useState<TextRun | null>(null); // click selects existing text without modifying it
  const [editing, setEditing] = useState<number | null>(null);
  const [draft, setDraft] = useState<DraftItem | null>(null);
  const [dims, setDims] = useState({ w: 600, h: 800 });
  const [runs, setRuns] = useState<TextRun[]>([]); // detected text on the current page
  const [rendered, setRendered] = useState(-1);
  const [hover, setHover] = useState<string | null>(null);
  const svg = useRef<SVGSVGElement>(null);
  const drag = useRef<DragState | null>(null);
  const nextId = useRef(0);
  const canvasEl = useRef<HTMLCanvasElement | null>(null);
  const editRef = useRef<HTMLInputElement>(null);
  const past = useRef<AnnotationItem[][]>([]);
  const future = useRef<AnnotationItem[][]>([]);
  const lastKey = useRef<string | null>(null);
  const [, bump] = useState(0);
  const { busy, error, run } = useTask();

  useEffect(() => {
    // load earlier (still editable) annotations for this document
    if (!blob) return undefined;
    let dead = false;
    Promise.all([getPref<Blob | null>(`annot-base:${id}`, null), loadAnnotations(id)]).then(
      ([b, saved]) => {
        if (dead) return;
        nextId.current = Math.max(0, ...saved.map((i) => i.id || 0));
        setItems(saved);
        setBase(b || blob);
      },
    );
    return () => {
      dead = true;
    };
  }, [blob, id]);

  useEffect(() => {
    // find existing text once the page is drawn (fonts are known by then)
    if (!pdf || rendered !== page) return undefined;
    let dead = false;
    getTextRuns(pdf, page + 1, SCALE)
      .then((r) => {
        if (!dead) setRuns(r);
      })
      .catch(() => {
        if (!dead) setRuns([]);
      });
    return () => {
      dead = true;
    };
  }, [pdf, page, rendered]);

  useEffect(() => {
    // focus the inline editor without the autoFocus prop
    if (editing !== null) editRef.current?.focus();
  }, [editing]);

  // ---- undo / redo: call snap() right before a change; same key = one step (e.g. typing) ----
  const snap = useCallback(
    (key: string | null = null) => {
      if (key && lastKey.current === key) return;
      lastKey.current = key;
      past.current.push(items);
      if (past.current.length > 60) past.current.shift();
      future.current = [];
      bump((n) => n + 1);
    },
    [items],
  );

  const patch = useCallback((itemId: number, p: Partial<AnnotationItem>) => {
    setItems((c) => c.map((x) => (x.id === itemId ? ({ ...x, ...p } as AnnotationItem) : x)));
  }, []);

  const undo = useCallback(() => {
    if (!past.current.length) return;
    future.current.push(items);
    setItems(past.current.pop() ?? []);
    lastKey.current = null;
    setSel(null);
    setEditing(null);
    bump((n) => n + 1);
  }, [items]);

  const redo = useCallback(() => {
    if (!future.current.length) return;
    past.current.push(items);
    setItems(future.current.pop() ?? []);
    lastKey.current = null;
    setSel(null);
    setEditing(null);
    bump((n) => n + 1);
  }, [items]);

  const remove = useCallback(
    (itemId: number) => {
      snap();
      setItems((c) => c.filter((x) => x.id !== itemId));
      setSel(null);
      setEditing(null);
    },
    [snap],
  );

  const mine = items.filter((i) => i.page === page);
  const selected = items.find((i) => i.id === sel);
  const editItem = items.find((i) => i.id === editing);
  const textual: TextualItem | undefined =
    selected?.type === 'text' || selected?.type === 'edit' ? selected : undefined;
  const editingTextual: TextualItem | undefined =
    editItem?.type === 'text' || editItem?.type === 'edit' ? editItem : undefined;
  const goPage = (n: number) => {
    setPage(n);
    setSel(null);
    setSelectedRun(null);
    setEditing(null);
    setRuns([]);
    setRendered(-1);
  };
  const setField = (k: string, v: unknown, key: string | boolean | null = null) => {
    if (sel === null) return;
    snap(key ? `${sel}:${k}` : null);
    patch(sel, { [k]: v } as Partial<AnnotationItem>);
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (editing !== null || (target && /INPUT|SELECT|TEXTAREA/.test(target.tagName))) return;
      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
      } else if (mod && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        redo();
      } else if ((e.key === 'Delete' || e.key === 'Backspace') && sel !== null) {
        e.preventDefault();
        remove(sel);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [sel, editing, items, undo, redo, remove]);

  const pt = (e: { clientX: number; clientY: number }): Point2D => {
    const r = svg.current?.getBoundingClientRect();
    if (!r) return [0, 0];
    return [(e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height];
  };

  // click on a detected line of existing text -> cover it with the page background and let the user retype it
  const startEdit = (r: TextRun) => {
    const existing = items.find((i) => i.type === 'edit' && i.runKey === r.key);
    if (existing) {
      setSelectedRun(null);
      setSel(existing.id);
      setEditing(existing.id);
      return;
    }
    const { bg, fg } = sampleBoxColors(canvasEl.current ?? document.createElement('canvas'), {
      x: r.x * dims.w,
      y: r.y * dims.h,
      w: r.w * dims.w,
      h: r.h * dims.h,
    });
    snap();
    const it: EditAnnotation = {
      id: ++nextId.current,
      page,
      type: 'edit',
      runKey: r.key,
      orig: r.str,
      text: r.str,
      x: r.x,
      y: r.y,
      w: r.w,
      h: r.h,
      by: r.by,
      size: r.size,
      color: fg,
      bg,
      family: r.family,
      bold: r.bold,
      italic: r.italic,
      underline: false,
      strike: false,
      align: 'left',
    };
    setItems((c) => [...c, it]);
    setSelectedRun(null);
    setSel(it.id);
    setEditing(it.id);
  };
  const selectRun = (r: TextRun) => {
    const existing = items.find((i) => i.type === 'edit' && i.runKey === r.key);
    setSelectedRun(existing ? null : r);
    setSel(existing?.id ?? null);
    setEditing(null);
  };

  const down = (e: ReactPointerEvent<SVGSVGElement>) => {
    // pointer down on empty page
    const [x, y] = pt(e);
    if (tool === 'select' || tool === 'edittext') {
      setSel(null);
      setSelectedRun(null);
      setEditing(null);
      return;
    }
    e.currentTarget.setPointerCapture(e.pointerId);
    if (tool === 'text') {
      snap();
      const it: TextAnnotation = {
        id: ++nextId.current,
        page,
        type: 'text',
        x,
        y,
        text: 'Text',
        size: 14,
        color,
        family: 'sans',
        bold: false,
        italic: false,
      };
      setItems((c) => [...c, it]);
      setSel(it.id);
      setEditing(it.id);
      setTool('select');
      return;
    }
    setSel(null);
    setDraft(
      tool === 'ink'
        ? { page, type: 'ink', color, points: [[x, y]] }
        : { page, type: tool, color, x, y, w: 0, h: 0, ox: x, oy: y },
    );
  };
  const startDrag = (
    e: ReactPointerEvent<SVGElement>,
    it: AnnotationItem,
    mode: 'move' | 'resize' = 'move',
  ) => {
    if (tool !== 'select') return;
    e.stopPropagation();
    setSel(it.id);
    if (editing !== it.id) setEditing(null);
    if (it.type === 'edit') return; // edited text stays over the original; it is not moved
    svg.current?.setPointerCapture(e.pointerId);
    drag.current = { id: it.id, mode, start: pt(e), orig: it, snapped: false };
  };
  const move = (e: ReactPointerEvent<SVGSVGElement>) => {
    const d = drag.current;
    const [x, y] = pt(e);
    if (d) {
      if (!d.snapped) {
        snap();
        d.snapped = true;
      }
      const dx = x - d.start[0];
      const dy = y - d.start[1];
      const o = d.orig;
      if (d.mode === 'resize' && (o.type === 'rect' || o.type === 'highlight')) {
        patch(d.id, { w: Math.max(0.01, o.w + dx), h: Math.max(0.01, o.h + dy) });
      } else if (o.type === 'ink') {
        patch(d.id, { points: o.points.map(([a, b]) => [a + dx, b + dy] as Point2D) });
      } else if (o.type !== 'edit') {
        patch(d.id, { x: o.x + dx, y: o.y + dy });
      }
      return;
    }
    if (!draft) return;
    setDraft(
      draft.type === 'ink'
        ? { ...draft, points: [...draft.points, [x, y]] }
        : {
            ...draft,
            x: Math.min(x, draft.ox),
            y: Math.min(y, draft.oy),
            w: Math.abs(x - draft.ox),
            h: Math.abs(y - draft.oy),
          },
    );
  };
  const up = () => {
    drag.current = null;
    if (draft && (draft.type === 'ink' ? draft.points.length > 1 : draft.w > 0.005)) {
      snap();
      const n: AnnotationItem =
        draft.type === 'ink'
          ? {
              id: ++nextId.current,
              page: draft.page,
              type: 'ink',
              color: draft.color,
              points: draft.points,
            }
          : {
              id: ++nextId.current,
              page: draft.page,
              type: draft.type,
              color: draft.color,
              x: draft.x,
              y: draft.y,
              w: draft.w,
              h: draft.h,
            };
      setItems((c) => [...c, n]);
      setSel(n.id);
      setTool('select');
    }
    setDraft(null);
  };
  const finishEdit = () => {
    lastKey.current = null;
    if (editItem?.type === 'text' && !editItem.text.trim()) remove(editItem.id);
    else setEditing(null);
  };

  const save = () =>
    run(async (p) => {
      const bad = items.find((i) => 'text' in i && i.text && !SAFE.test(i.text));
      if (bad && 'text' in bad) {
        throw new Error(
          `"${bad.text.slice(0, 30)}" has characters the built-in fonts can't draw. Use Latin letters, digits and common punctuation.`,
        );
      }
      if (!base) throw new Error('Document not ready.');
      if (!(await getPref<Blob | null>(`annot-base:${id}`, null))) {
        await checkQuota(base.size);
        await setPref(`annot-base:${id}`, base);
      }
      const out = await pdfOps.annotate(base, items, { onProgress: p });
      await replaceDocumentBlob(id, out, { label: 'Annotations' });
      await saveAnnotations(id, items);
      nav(`/view/${id}`);
    });

  const W = dims.w;
  const H = dims.h;
  const box = (it: DrawnItem) => {
    if (it.type === 'text') {
      return {
        x: it.x * W - 2,
        y: it.y * H - it.size * SCALE,
        w: Math.max(24, it.text.length * it.size * SCALE * 0.55) + 4,
        h: it.size * SCALE * 1.3,
      };
    }
    if (it.type === 'ink') {
      const xs = it.points.map((q) => q[0] * W);
      const ys = it.points.map((q) => q[1] * H);
      const x = Math.min(...xs);
      const y = Math.min(...ys);
      return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
    }
    return { x: it.x * W, y: it.y * H, w: it.w * W, h: it.h * H };
  };
  const tp = (it: TextualItem) => ({
    fontSize: it.size * SCALE,
    fill: it.color,
    fontFamily: CSS_FAMILY[it.family || 'sans'],
    fontWeight: it.bold ? 700 : 400,
    fontStyle: it.italic ? 'italic' : 'normal',
    textDecoration:
      [it.underline && 'underline', it.strike && 'line-through'].filter(Boolean).join(' ') ||
      undefined,
  });
  const visual = (it: DrawnItem, hideText = false): ReactNode => {
    if (it.type === 'edit') {
      const ax =
        it.align === 'center'
          ? (it.x + it.w / 2) * W
          : it.align === 'right'
            ? (it.x + it.w) * W
            : it.x * W;
      return (
        <>
          <rect x={it.x * W} y={it.y * H} width={it.w * W} height={it.h * H} fill={it.bg} />
          {!hideText && it.text && (
            <text
              x={ax}
              y={it.by * H}
              textAnchor={it.align === 'center' ? 'middle' : it.align === 'right' ? 'end' : 'start'}
              {...tp(it)}
              style={{ userSelect: 'none' }}
            >
              {it.text}
            </text>
          )}
        </>
      );
    }
    if (it.type === 'text')
      return hideText ? null : (
        <text x={it.x * W} y={it.y * H} {...tp(it)} style={{ userSelect: 'none' }}>
          {it.text}
        </text>
      );
    if (it.type === 'ink')
      return (
        <polyline
          fill="none"
          stroke={it.color}
          strokeWidth={1.8 * SCALE}
          strokeLinejoin="round"
          points={it.points.map(([x, y]) => `${x * W},${y * H}`).join(' ')}
        />
      );
    return (
      <rect
        x={it.x * W}
        y={it.y * H}
        width={it.w * W}
        height={it.h * H}
        fill={it.type === 'highlight' ? it.color : 'none'}
        fillOpacity={0.35}
        stroke={it.type === 'rect' ? it.color : 'none'}
        strokeWidth={1.5 * SCALE}
      />
    );
  };
  const shape = (it: AnnotationItem) => {
    const b = box(it);
    const grab = tool === 'select';
    const on = sel === it.id;
    return (
      <g
        key={it.id}
        style={{
          pointerEvents: grab ? 'auto' : 'none',
          cursor: grab ? (it.type === 'edit' ? 'pointer' : 'move') : undefined,
        }}
        onPointerDown={(e) => startDrag(e, it)}
        onDoubleClick={() => (it.type === 'text' || it.type === 'edit') && setEditing(it.id)}
      >
        <rect
          x={b.x}
          y={b.y}
          width={Math.max(b.w, 8)}
          height={Math.max(b.h, 8)}
          fill="transparent"
        />
        {visual(it, editing === it.id)}
        {on && (
          <rect
            x={b.x - 3}
            y={b.y - 3}
            width={b.w + 6}
            height={b.h + 6}
            fill="none"
            stroke="#2563eb"
            strokeDasharray="4 3"
          />
        )}
        {on && (it.type === 'rect' || it.type === 'highlight') && (
          <circle
            cx={b.x + b.w}
            cy={b.y + b.h}
            r={6}
            fill="#2563eb"
            style={{ cursor: 'nwse-resize' }}
            onPointerDown={(e) => startDrag(e, it, 'resize')}
          />
        )}
      </g>
    );
  };
  const inputStyle = (it: TextualItem): CSSProperties => {
    const fs = it.size * SCALE;
    const isEdit = it.type === 'edit';
    return {
      left: it.x * W - 2,
      top: isEdit ? it.by * H - fs * 0.98 - 1 : it.y * H - fs,
      fontSize: fs,
      lineHeight: 1.25,
      color: it.color,
      fontFamily: CSS_FAMILY[it.family || 'sans'],
      fontWeight: it.bold ? 700 : 400,
      fontStyle: it.italic ? 'italic' : 'normal',
      textDecoration:
        [it.underline && 'underline', it.strike && 'line-through'].filter(Boolean).join(' ') ||
        'none',
      textAlign: it.align || 'left',
      background: isEdit ? it.bg : 'rgba(255,255,255,.9)',
      width: Math.max(80, isEdit ? it.w * W : 0, it.text.length * fs * 0.6 + 16),
    };
  };
  const fieldCls =
    'mt-1.5 block rounded-ui border border-line bg-surface px-2.5 py-2 text-sm font-normal';

  const err = storeErr || pdfErr;
  return (
    <div className="mx-auto max-w-[1400px] space-y-4">
      <div className="flex flex-wrap items-center gap-3 rounded-ui border border-line bg-surface px-4 py-3">
        <Link to="/library" aria-label="Back to library">
          <Button size="icon">
            <ArrowLeft size={16} />
          </Button>
        </Link>
        <div className="min-w-0 truncate font-semibold" title={meta?.name}>
          {meta?.name || 'Annotate'}
        </div>
        <span className="rounded-full bg-brand/10 px-2.5 py-1 text-xs text-brand">
          Saved on this device
        </span>
        <span className="flex-1" />
        <Button disabled={!past.current.length} onClick={undo}>
          <Undo2 size={14} /> Undo
        </Button>
        <Button disabled={!future.current.length} onClick={redo}>
          <Redo2 size={14} /> Redo
        </Button>
        <Button
          variant="primary"
          disabled={busy || !base || (!items.length && base === blob)}
          onClick={save}
        >
          {busy && <Spinner />} Save changes
        </Button>
      </div>
      {err && <Alert>{err.message}</Alert>}
      {error && <Alert>{error}</Alert>}
      {tool === 'edittext' && rendered === page && !runs.length && (
        <Alert tone="info">
          No editable text found on this page. It may be a scanned image, a rotated page, or text
          drawn as shapes.
        </Alert>
      )}
      {pdf && (
        <div className="grid overflow-hidden rounded-ui border border-line bg-surface-2 lg:grid-cols-[68px_132px_minmax(0,1fr)_300px]">
          <nav
            aria-label="Tools"
            className="flex gap-2 border-b border-line bg-surface p-2 lg:flex-col lg:items-center lg:border-b-0 lg:border-r"
          >
            {TOOLS.map(([k, label, Icon]) => (
              <button
                key={k}
                type="button"
                title={label}
                aria-label={label}
                aria-pressed={tool === k}
                onClick={() => setTool(k)}
                className={`flex h-11 w-11 items-center justify-center rounded-ui ${tool === k ? 'bg-brand text-brand-fg' : 'text-fg hover:bg-surface-2'}`}
              >
                <Icon size={20} />
              </button>
            ))}
          </nav>
          <aside
            aria-label="Pages"
            className="hidden max-h-[780px] flex-col items-center gap-3 overflow-y-auto border-r border-line p-3 lg:flex"
          >
            {Array.from({ length: pdf.numPages }, (_, i) => (
              <button
                key={i}
                type="button"
                aria-label={`Page ${i + 1}`}
                onClick={() => goPage(i)}
                className="flex flex-col items-center gap-1"
              >
                <div
                  className={`overflow-hidden rounded border-2 ${i === page ? 'border-brand' : 'border-line'}`}
                >
                  <PdfPage pdf={pdf} pageNumber={i + 1} scale={0.15} />
                </div>
                <span className="text-xs text-muted">{i + 1}</span>
              </button>
            ))}
          </aside>
          <div className="flex justify-center overflow-auto p-6">
            <PdfPage
              key={page}
              pdf={pdf}
              pageNumber={page + 1}
              scale={SCALE}
              eager
              onRendered={(r) => {
                canvasEl.current = r.canvas;
                setDims({ w: r.width, h: r.height });
                setRendered(page);
              }}
            >
              <svg
                ref={svg}
                width={W}
                height={H}
                className="absolute inset-0 touch-none"
                style={{
                  cursor:
                    tool === 'select'
                      ? 'default'
                      : tool === 'edittext' || tool === 'text'
                        ? 'text'
                        : 'crosshair',
                }}
                onPointerDown={down}
                onPointerMove={move}
                onPointerUp={up}
              >
                {mine.map(shape)}
                {tool === 'edittext' &&
                  runs.map((r) => (
                    <rect
                      key={r.key}
                      x={r.x * W}
                      y={r.y * H}
                      width={r.w * W}
                      height={r.h * H}
                      fill="transparent"
                      stroke="#2563eb"
                      strokeWidth={1}
                      strokeOpacity={selectedRun?.key === r.key || hover === r.key ? 1 : 0.3}
                      style={{ cursor: 'text' }}
                      onPointerEnter={() => setHover(r.key)}
                      onPointerLeave={() => setHover(null)}
                      onPointerDown={(e) => {
                        e.stopPropagation();
                        selectRun(r);
                      }}
                    />
                  ))}
                {draft && visual(draft)}
              </svg>
              {editingTextual && editingTextual.page === page && (
                <input
                  ref={editRef}
                  aria-label="Annotation text"
                  value={editingTextual.text}
                  onFocus={(e) => e.target.select()}
                  onChange={(e) => {
                    snap(`${editingTextual.id}:text`);
                    patch(editingTextual.id, { text: e.target.value });
                  }}
                  onBlur={finishEdit}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === 'Escape') e.currentTarget.blur();
                  }}
                  className="absolute border border-brand px-0.5 outline-none"
                  style={inputStyle(editingTextual)}
                />
              )}
            </PdfPage>
          </div>
          <aside
            aria-label="Selected item"
            className="space-y-4 border-t border-line bg-surface p-5 lg:border-l lg:border-t-0"
          >
            <div className="flex items-center justify-between">
              <Button
                size="icon"
                disabled={page === 0}
                aria-label="Previous page"
                onClick={() => goPage(page - 1)}
              >
                <ChevronLeft size={16} />
              </Button>
              <span className="text-sm">
                Page {page + 1} / {pdf.numPages}
              </span>
              <Button
                size="icon"
                disabled={page >= pdf.numPages - 1}
                aria-label="Next page"
                onClick={() => goPage(page + 1)}
              >
                <ChevronRight size={16} />
              </Button>
            </div>
            <h2 className="font-display text-lg font-bold">
              {selectedRun ? 'Selected PDF text' : selected ? ITEM_LABELS[selected.type] : 'Color'}
            </h2>
            {selectedRun && (
              <div className="space-y-3 rounded-ui border border-line bg-surface-2 p-3">
                <p className="break-words text-sm text-fg">“{selectedRun.str}”</p>
                <p className="text-xs text-muted">
                  Original appearance is unchanged. Choose Edit text to create an overlay and adjust
                  its formatting.
                </p>
                <Button
                  size="sm"
                  variant="primary"
                  className="w-full"
                  onClick={() => startEdit(selectedRun)}
                >
                  Edit text
                </Button>
              </div>
            )}
            {!selectedRun && (
              <div className="flex flex-wrap gap-2.5">
                {COLORS.map((c) => (
                  <button
                    key={c}
                    type="button"
                    aria-label={`Color ${c}`}
                    title={c}
                    onClick={() => {
                      setColor(c);
                      if (selected) setField('color', c);
                    }}
                    className={`h-7 w-7 rounded-full border-[3px] ${(selected ? selected.color : color) === c ? 'border-fg' : 'border-surface ring-1 ring-line'}`}
                    style={{ background: c }}
                  />
                ))}
              </div>
            )}
            {textual && (
              <>
                <label htmlFor="annot-wording" className="block text-sm font-medium">
                  Wording
                  <input
                    id="annot-wording"
                    aria-label="Wording"
                    value={textual.text}
                    onChange={(e) => setField('text', e.target.value, true)}
                    className={`${fieldCls} w-full`}
                  />
                </label>
                {!SAFE.test(textual.text) && (
                  <p className="text-xs text-danger">
                    Some characters can't be drawn with the built-in fonts and will block saving.
                  </p>
                )}
                <div className="flex gap-3">
                  <label htmlFor="annot-size" className="text-sm font-medium">
                    Size
                    <input
                      id="annot-size"
                      aria-label="Text size"
                      type="number"
                      min="6"
                      max="96"
                      step="0.5"
                      value={Math.round(textual.size * 10) / 10}
                      onChange={(e) =>
                        setField(
                          'size',
                          Math.min(96, Math.max(6, Number(e.target.value) || 12)),
                          true,
                        )
                      }
                      className={`${fieldCls} w-20`}
                    />
                  </label>
                  <label htmlFor="annot-font" className="min-w-0 flex-1 text-sm font-medium">
                    Font
                    <select
                      id="annot-font"
                      value={textual.family || 'sans'}
                      onChange={(e) => setField('family', e.target.value)}
                      className={`${fieldCls} w-full`}
                    >
                      <option value="sans">Sans (Helvetica)</option>
                      <option value="serif">Serif (Times)</option>
                      <option value="mono">Mono (Courier)</option>
                    </select>
                  </label>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  <Button
                    size="icon"
                    variant={textual.bold ? 'primary' : 'secondary'}
                    aria-pressed={!!textual.bold}
                    aria-label="Bold"
                    onClick={() => setField('bold', !textual.bold)}
                  >
                    <Bold size={14} />
                  </Button>
                  <Button
                    size="icon"
                    variant={textual.italic ? 'primary' : 'secondary'}
                    aria-pressed={!!textual.italic}
                    aria-label="Italic"
                    onClick={() => setField('italic', !textual.italic)}
                  >
                    <Italic size={14} />
                  </Button>
                  <Button
                    size="icon"
                    variant={textual.underline ? 'primary' : 'secondary'}
                    aria-pressed={!!textual.underline}
                    aria-label="Underline"
                    onClick={() => setField('underline', !textual.underline)}
                  >
                    <Underline size={14} />
                  </Button>
                  <Button
                    size="icon"
                    variant={textual.strike ? 'primary' : 'secondary'}
                    aria-pressed={!!textual.strike}
                    aria-label="Strikethrough"
                    onClick={() => setField('strike', !textual.strike)}
                  >
                    <Strikethrough size={14} />
                  </Button>
                  {textual.type === 'edit' &&
                    ALIGNMENTS.map(([a, Icon]) => (
                      <Button
                        key={a}
                        size="icon"
                        variant={(textual.align || 'left') === a ? 'primary' : 'secondary'}
                        aria-label={`Align ${a}`}
                        onClick={() => setField('align', a)}
                      >
                        <Icon size={14} />
                      </Button>
                    ))}
                </div>
                <div className="flex flex-wrap items-center gap-4 text-sm">
                  <label htmlFor="annot-text-color" className="flex items-center gap-2">
                    Text color
                    <input
                      id="annot-text-color"
                      aria-label="Text color"
                      type="color"
                      value={textual.color}
                      onChange={(e) => setField('color', e.target.value, true)}
                      className="h-7 w-9 cursor-pointer rounded border border-line bg-transparent"
                    />
                  </label>
                  {textual.type === 'edit' && (
                    <label
                      htmlFor="annot-patch-color"
                      className="flex items-center gap-2"
                      title="Color of the patch that hides the original text"
                    >
                      Patch
                      <input
                        id="annot-patch-color"
                        aria-label="Patch color"
                        type="color"
                        value={textual.bg}
                        onChange={(e) => setField('bg', e.target.value, true)}
                        className="h-7 w-9 cursor-pointer rounded border border-line bg-transparent"
                      />
                    </label>
                  )}
                </div>
              </>
            )}
            {selected?.type === 'edit' ? (
              <div className="grid gap-2">
                <Button
                  size="sm"
                  onClick={() => {
                    snap();
                    patch(selected.id, { text: '' });
                    setEditing(null);
                  }}
                >
                  <Trash2 size={14} /> Delete this text
                </Button>
                <Button size="sm" variant="ghost" onClick={() => remove(selected.id)}>
                  Restore original
                </Button>
              </div>
            ) : selected ? (
              <Button variant="danger" className="w-full" onClick={() => remove(selected.id)}>
                <Trash2 size={14} /> Delete
              </Button>
            ) : (
              !selectedRun && (
                <p className="text-sm text-muted">
                  Pick <b>Edit existing text</b> and click a line to select it. Its appearance will
                  stay unchanged until you choose <b>Edit text</b>. Use Select to move things you
                  added.
                </p>
              )
            )}
            <p className="border-t border-line pt-3 text-xs leading-relaxed text-muted">
              Edited text is placed over a patch that hides the original, using standard PDF fonts,
              so the look can differ slightly. The original text stays in the file's data
              underneath, so don't use this to hide sensitive information. Ctrl+Z undoes; Delete
              removes the selected item.
            </p>
          </aside>
        </div>
      )}
    </div>
  );
}
