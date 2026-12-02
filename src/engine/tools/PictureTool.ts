/**
 * Picture tool: move and resize an imported picture (or a sketch).
 *
 * Pictures are pixel layers at page size, so the tool keeps a copy of the
 * picture's pixels when it starts and redraws that copy at the new place and
 * size on every move. Shrinking and growing again in one go keeps full quality.
 * Drag a corner to resize (the shape stays the same; Shift on a keyboard lets
 * you stretch), drag inside the picture to move it.
 */
import type { Id, Vec2 } from '@/types/document';
import { documentStore } from '@/stores/documentStore';
import { selectionStore } from '@/stores/selectionStore';
import { toolStore, type ToolId } from '@/stores/toolStore';
import { toast } from '@/stores/uiStore';
import { ctxOf, getSurface, notifySurface, onSurfaceChange } from '../raster/surfaces';
import { beginSurfaceEdit } from '../brushes/brushEngine';
import { screenTol } from './helpers';
import type { Tool, ToolPointer } from './types';

export interface PictureBox {
  layerId: Id;
  x: number;
  y: number;
  w: number;
  h: number;
}

type Corner = 'nw' | 'ne' | 'se' | 'sw';

/** The picture's pixels (cropped to the picture) and where they are drawn now. */
let held: { layerId: Id; source: HTMLCanvasElement; box: PictureBox } | null = null;
let drag: { kind: 'move' | Corner; start: Vec2; from: PictureBox; record: ReturnType<typeof beginSurfaceEdit> } | null = null;
let writing = false;
/** Tool to go back to when the picture is done. */
let backTo: ToolId = 'select';

const doc = () => documentStore.getState().doc;

/** Pixel layers that hold a picture (not paint-reveal covers). */
export function isPictureLayer(id: Id | undefined | null): boolean {
  const l = id ? doc().layers[id] : undefined;
  return !!l && (l.type === 'reference' || l.type === 'raster') && !l.reveal;
}

/** The picture to work on: the active layer when it is a picture, else the top picture or sketch. */
export function pictureTarget(): Id | null {
  const d = doc();
  const active = selectionStore.getState().activeLayerId;
  if (isPictureLayer(active)) return active;
  return [...d.layerOrder].reverse().find((id) => isPictureLayer(id) && d.layers[id].type === 'reference') ?? [...d.layerOrder].reverse().find((id) => isPictureLayer(id)) ?? null;
}

/** Box around the non-empty pixels of a layer, or null when it is empty. */
function contentBounds(c: HTMLCanvasElement): { x: number; y: number; w: number; h: number } | null {
  const { width: W, height: H } = c;
  const data = ctxOf(c).getImageData(0, 0, W, H).data;
  let x0 = W;
  let y0 = H;
  let x1 = -1;
  let y1 = -1;
  for (let y = 0; y < H; y++) {
    const row = y * W * 4;
    for (let x = 0; x < W; x++) {
      if (data[row + x * 4 + 3] > 4) {
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        y1 = y;
      }
    }
  }
  return x1 < 0 ? null : { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}

function surfaceOf(id: Id) {
  const { width, height } = doc().canvas;
  return getSurface(id, width, height);
}

/** Takes a copy of the picture's pixels so it can be moved and resized. */
function hold(id: Id): boolean {
  const c = surfaceOf(id);
  const b = contentBounds(c);
  if (!b) {
    held = null;
    return false;
  }
  const source = document.createElement('canvas');
  source.width = b.w;
  source.height = b.h;
  source.getContext('2d')!.drawImage(c, b.x, b.y, b.w, b.h, 0, 0, b.w, b.h);
  held = { layerId: id, source, box: { layerId: id, ...b } };
  return true;
}

function show() {
  toolStore.getState().setInteraction({ pictureBox: held ? { ...held.box } : null });
}

/** Picks the picture again (after undo, a new import or a layer change). */
export function refreshPicture() {
  if (toolStore.getState().active !== 'picture') return;
  const id = pictureTarget();
  if (!id || !hold(id)) held = null;
  show();
}

function draw(box: PictureBox) {
  if (!held) return;
  const c = surfaceOf(held.layerId);
  const ctx = ctxOf(c);
  writing = true;
  ctx.save();
  ctx.clearRect(0, 0, c.width, c.height);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(held.source, box.x, box.y, box.w, box.h);
  ctx.restore();
  notifySurface(held.layerId);
  writing = false;
  held.box = box;
  show();
}

/** Records the change from `before` to the picture as it is now (one undo step). */
function record(label: string, rec: ReturnType<typeof beginSurfaceEdit>, a: PictureBox, b: PictureBox) {
  const x0 = Math.min(a.x, b.x);
  const y0 = Math.min(a.y, b.y);
  const x1 = Math.max(a.x + a.w, b.x + b.w);
  const y1 = Math.max(a.y + a.h, b.y + b.h);
  const patch = rec({ x: x0 - 2, y: y0 - 2, w: x1 - x0 + 4, h: y1 - y0 + 4 });
  if (!patch) return;
  writing = true;
  documentStore.getState().pushRaster(label, [patch]);
  writing = false;
}

// Someone else changed the picture (undo, painting, a new import): take a fresh copy.
onSurfaceChange((id) => {
  if (writing || toolStore.getState().active !== 'picture') return;
  if (held && id !== held.layerId) return;
  queueMicrotask(refreshPicture);
});
selectionStore.subscribe((s, prev) => {
  if (s.activeLayerId !== prev.activeLayerId && isPictureLayer(s.activeLayerId)) refreshPicture();
});

/** Places the picture in the middle of the page, as big as fits. */
export function fitPicture(mode: 'fit' | 'fill' = 'fit') {
  if (!held) refreshPicture();
  if (!held) return;
  const { width: W, height: H } = doc().canvas;
  const { w, h } = held.box;
  const s = mode === 'fit' ? Math.min(W / w, H / h) : Math.max(W / w, H / h);
  const box = { layerId: held.layerId, w: w * s, h: h * s, x: (W - w * s) / 2, y: (H - h * s) / 2 };
  const from = held.box;
  const rec = beginSurfaceEdit(surfaceOf(held.layerId), held.layerId);
  draw(box);
  record(mode === 'fit' ? 'Fit picture to page' : 'Fill page with picture', rec, from, box);
}

/** Finish: go back to the tool used before. */
export function donePicture() {
  toolStore.getState().setActive(backTo === 'picture' ? 'select' : backTo);
}

/** Switches to the Picture tool for this layer (right after an import). */
export function editPicture(id: Id) {
  selectionStore.getState().setActiveLayer(id);
  const t = toolStore.getState();
  if (t.active === 'picture') refreshPicture();
  else t.setActive('picture');
}

const corners = (b: PictureBox): [Corner, Vec2][] => [
  ['nw', { x: b.x, y: b.y }],
  ['ne', { x: b.x + b.w, y: b.y }],
  ['se', { x: b.x + b.w, y: b.y + b.h }],
  ['sw', { x: b.x, y: b.y + b.h }],
];

const OPPOSITE: Record<Corner, Corner> = { nw: 'se', ne: 'sw', se: 'nw', sw: 'ne' };

function hitCorner(b: PictureBox, p: ToolPointer): Corner | null {
  const tol = screenTol(p.pointerType === 'mouse' ? 10 : 26);
  let best: Corner | null = null;
  let bestD = Infinity;
  for (const [k, c] of corners(b)) {
    const d = Math.hypot(c.x - p.doc.x, c.y - p.doc.y);
    if (d <= tol && d < bestD) {
      best = k;
      bestD = d;
    }
  }
  return best;
}

const inside = (b: PictureBox, q: Vec2) => q.x >= b.x && q.x <= b.x + b.w && q.y >= b.y && q.y <= b.y + b.h;

/** New box for a corner drag: the opposite corner stays put. */
export function resizeBox(from: PictureBox, corner: Corner, to: Vec2, keepShape: boolean): PictureBox {
  const anchor = corners(from).find(([k]) => k === OPPOSITE[corner])![1];
  const sx = corner === 'ne' || corner === 'se' ? 1 : -1;
  const sy = corner === 'se' || corner === 'sw' ? 1 : -1;
  const min = 8;
  let w = Math.max(min, (to.x - anchor.x) * sx);
  let h = Math.max(min, (to.y - anchor.y) * sy);
  if (keepShape) {
    const s = Math.max(w / from.w, h / from.h, min / Math.min(from.w, from.h));
    w = from.w * s;
    h = from.h * s;
  }
  return { layerId: from.layerId, w, h, x: sx > 0 ? anchor.x : anchor.x - w, y: sy > 0 ? anchor.y : anchor.y - h };
}

export const PictureTool: Tool = {
  id: 'picture',
  label: 'Picture (move & resize)',
  hint: 'Drag a corner to make the picture bigger or smaller. Drag inside it to move it.',
  cursor: (p) => {
    const b = held?.box;
    if (!b || !p) return 'default';
    const c = hitCorner(b, p);
    if (c) return c === 'nw' || c === 'se' ? 'nwse-resize' : 'nesw-resize';
    return inside(b, p.doc) ? 'move' : 'default';
  },
  onActivate() {
    const id = pictureTarget();
    if (!id) {
      toast('Import a picture first (the picture button at the top), then come back here to resize it.', 'info');
      held = null;
    } else {
      selectionStore.getState().setActiveLayer(id);
      if (!hold(id)) toast('This picture layer is empty.', 'info');
    }
    show();
  },
  onDeactivate() {
    held = null;
    drag = null;
  },
  onDown(p) {
    if (p.button !== 0) return;
    if (!held) refreshPicture();
    if (!held) return;
    const b = held.box;
    const corner = hitCorner(b, p);
    if (!corner && !inside(b, p.doc)) return;
    drag = { kind: corner ?? 'move', start: p.doc, from: { ...b }, record: beginSurfaceEdit(surfaceOf(held.layerId), held.layerId) };
  },
  onMove(p, dragging) {
    if (!dragging || !drag || !held) return;
    const f = drag.from;
    const box =
      drag.kind === 'move'
        ? { ...f, x: f.x + p.doc.x - drag.start.x, y: f.y + p.doc.y - drag.start.y }
        : resizeBox(f, drag.kind, p.doc, !p.shift);
    const pct = Math.round((box.w / held.source.width) * 100);
    draw(box);
    toolStore.getState().setInteraction({ status: drag.kind === 'move' ? 'Moving the picture' : `Size ${pct}%` });
  },
  onUp() {
    if (!drag || !held) return;
    const d = drag;
    drag = null;
    toolStore.getState().setInteraction({ status: '' });
    const to = held.box;
    if (to.x === d.from.x && to.y === d.from.y && to.w === d.from.w && to.h === d.from.h) return;
    record(d.kind === 'move' ? 'Move picture' : 'Resize picture', d.record, d.from, to);
  },
  onKeyDown(e) {
    if (e.key === 'Escape' && drag && held) {
      draw(drag.from);
      drag = null;
      return true;
    }
    if (e.key === 'Enter') {
      donePicture();
      return true;
    }
    return false;
  },
};

/** Remembers which tool to go back to when the picture is done. */
toolStore.subscribe((s, prev) => {
  if (s.active === 'picture' && prev.active !== 'picture') backTo = prev.active;
});
