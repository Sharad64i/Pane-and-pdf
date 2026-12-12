export const TEXT_BLOCK = 'textBlock';
export const HANDLE_R = 6; // screen px
export const ROTATE_OFFSET = 28; // screen px above top edge
export const MIN_BLOCK_W = 0.04; // normalized page width
export const MIN_SCALE = 0.2;
export const MAX_SCALE = 8;
export const SNAP_ANGLE = 15;

export const DEFAULT_BLOCK = {
  fontFamily: 'sans',
  fontSize: 16, // pt at scale 1
  lineHeight: 1.35,
  color: '#111827',
  align: 'left',
  padding: 8, // px at base layout
};

const FONTS = {
  sans: "'AnnotNoto', Helvetica, Arial, sans-serif",
  serif: '"Times New Roman", Times, serif',
  mono: '"Courier New", Courier, monospace',
};

export function cssFontFamily(family) {
  return FONTS[family] || FONTS.sans;
}

let _id = 1;
export function nextId(items = []) {
  const max = items.reduce((m, it) => Math.max(m, it.id || 0), 0);
  _id = Math.max(_id, max + 1);
  return _id++;
}
export function ensureIdCounter(items = []) {
  const max = items.reduce((m, it) => Math.max(m, it.id || 0), 0);
  _id = Math.max(_id, max + 1);
}

export function createTextBlock({ page, x, y, html = '<p>Text</p>', w = 0.28, h = 0.12, style = {} }) {
  const baseW = Math.max(MIN_BLOCK_W, w);
  const baseH = Math.max(0.03, h);
  return {
    id: nextId(),
    page,
    type: TEXT_BLOCK,
    x: clamp01(x),
    y: clamp01(y),
    w: baseW,
    h: baseH,
    baseW,
    baseH,
    scale: 1,
    rotation: 0,
    html,
    style: { ...DEFAULT_BLOCK, ...style },
  };
}

export function normalizeAnnotItem(it) {
  if (!it || typeof it !== 'object') return it;
  if (it.type !== TEXT_BLOCK) return it;
  const baseW = num(it.baseW, num(it.w, 0.2)) || 0.2;
  const baseH = num(it.baseH, num(it.h, 0.1)) || 0.1;
  const scale = Math.min(MAX_SCALE, Math.max(MIN_SCALE, num(it.scale, baseW ? num(it.w, baseW) / baseW : 1) || 1));
  const style = { ...DEFAULT_BLOCK, ...(it.style || {}) };
  return {
    ...it,
    x: num(it.x, 0), y: num(it.y, 0),
    baseW: Math.max(MIN_BLOCK_W, baseW),
    baseH: Math.max(0.02, baseH),
    scale,
    w: Math.max(MIN_BLOCK_W * scale, num(it.w, baseW * scale)),
    h: Math.max(0.02 * scale, num(it.h, baseH * scale)),
    rotation: num(it.rotation, 0),
    html: typeof it.html === 'string' && it.html ? it.html : '<p></p>',
    style,
  };
}

export function normalizeItems(items) {
  const arr = Array.isArray(items) ? items.map(normalizeAnnotItem).filter(Boolean) : [];
  ensureIdCounter(arr);
  return arr;
}

export function clamp01(v) { return Math.min(1, Math.max(0, v)); }
const num = (v, fb) => (typeof v === 'number' && Number.isFinite(v) ? v : fb);

export function blockBox(it) {
  return { x: it.x, y: it.y, w: it.w, h: it.h };
}

export function rotatePoint(px, py, cx, cy, angleDeg) {
  const a = (angleDeg * Math.PI) / 180;
  const cos = Math.cos(a), sin = Math.sin(a);
  const dx = px - cx, dy = py - cy;
  return { x: cx + dx * cos - dy * sin, y: cy + dx * sin + dy * cos };
}

function cornerLocal(corner, w, h) {
  if (corner === 'nw') return { x: 0, y: 0 };
  if (corner === 'ne') return { x: w, y: 0 };
  if (corner === 'sw') return { x: 0, y: h };
  return { x: w, y: h }; // se
}

export function resizeBlockFromCorner(it, corner, dx, dy) {
  // dx,dy in unrotated local page coords
  const opp = { nw: 'se', ne: 'sw', sw: 'ne', se: 'nw' }[corner];
  let newW = it.w;
  if (corner === 'se' || corner === 'ne') newW = it.w + dx;
  else newW = it.w - dx;
  let newHFromDy;
  if (corner === 'se' || corner === 'sw') newHFromDy = it.h + dy;
  else newHFromDy = it.h - dy;
  const scaleFromW = newW / (it.baseW || 0.2);
  const scaleFromH = newHFromDy / (it.baseH || 0.1);
  const newScaleRaw = Math.abs(scaleFromW - (it.scale || 1)) >= Math.abs(scaleFromH - (it.scale || 1)) ? scaleFromW : scaleFromH;
  const scale = Math.min(MAX_SCALE, Math.max(MIN_SCALE, newScaleRaw));
  const w = (it.baseW || 0.2) * scale;
  const h = (it.baseH || 0.1) * scale;

  const rot = it.rotation || 0;
  const oldCx = it.x + it.w / 2;
  const oldCy = it.y + it.h / 2;
  const anchor = cornerLocal(opp, it.w, it.h);
  const anchorWorld = rotatePoint(it.x + anchor.x, it.y + anchor.y, oldCx, oldCy, rot);

  const anchorNew = cornerLocal(opp, w, h);
  // solve for new center so that anchor world stays fixed
  const dLocalNew = { x: anchorNew.x - w / 2, y: anchorNew.y - h / 2 };
  const a = (rot * Math.PI) / 180;
  const cos = Math.cos(a), sin = Math.sin(a);
  const rdx = dLocalNew.x * cos - dLocalNew.y * sin;
  const rdy = dLocalNew.x * sin + dLocalNew.y * cos;
  const newCx = anchorWorld.x - rdx;
  const newCy = anchorWorld.y - rdy;
  const x = newCx - w / 2;
  const y = newCy - h / 2;
  return { ...it, scale, w, h, x, y };
}

export function nudgeBlock(it, dx, dy) {
  return { ...it, x: it.x + dx, y: it.y + dy };
}

export function plainTextToHtml(text) {
  const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const lines = String(text || '').replace(/\r\n?/g, '\n').split('\n');
  return lines.map((l) => `<p>${esc(l) || '<br>'}</p>`).join('');
}
