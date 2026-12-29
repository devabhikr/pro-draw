/**
 * Raster surfaces: one <canvas> per raster/mask layer at document resolution.
 *
 * Pixels live outside the immutable document (it only stores the layer and an
 * asset id). Surfaces are never discarded when a layer is deleted, so undo can
 * bring a layer back with its pixels intact. Undo for painting uses dirty-rect
 * ImageData snapshots (see RasterPatch), never whole-document copies.
 */
import type { Id } from '@/types/document';

export interface RasterRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface RasterPatch {
  layerId: Id;
  rect: RasterRect;
  before: ImageData;
  after: ImageData;
}

type Listener = (layerId: Id) => void;

const surfaces = new Map<Id, HTMLCanvasElement>();
/** Layers with pixels outside the page (the page was made smaller): their whole picture. */
const offPage = new Map<Id, HTMLCanvasElement>();
const listeners = new Set<Listener>();

export function onSurfaceChange(fn: Listener): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function notifySurface(layerId: Id) {
  for (const l of listeners) l(layerId);
}

function makeCanvas(w: number, h: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w));
  c.height = Math.max(1, Math.round(h));
  return c;
}

/** Returns (creating if needed) the surface for a layer, resized to the document size. */
export function getSurface(layerId: Id, width: number, height: number): HTMLCanvasElement {
  let c = surfaces.get(layerId);
  if (!c) {
    c = makeCanvas(width, height);
    c.className = 'layer-canvas';
    c.dataset.layer = layerId;
    surfaces.set(layerId, c);
  } else if (c.width !== Math.round(width) || c.height !== Math.round(height)) {
    // Preserve existing pixels anchored at the top-left when the canvas size changes. What falls
    // off a smaller page is kept aside, so it is back when the page grows again (or on undo).
    const all = wholeSurface(layerId, true)!;
    c.width = Math.round(width);
    c.height = Math.round(height);
    c.getContext('2d')!.drawImage(all, 0, 0);
    if (all.width > c.width || all.height > c.height) offPage.set(layerId, all);
    else offPage.delete(layerId);
  }
  return c;
}

/** The layer's pixels with the part that is off the page now (what a save must keep). */
export function wholeSurface(layerId: Id, copy = false): HTMLCanvasElement | null {
  const c = surfaces.get(layerId);
  if (!c) return null;
  const kept = offPage.get(layerId);
  if (!kept && !copy) return c;
  const all = makeCanvas(Math.max(c.width, kept?.width ?? 0), Math.max(c.height, kept?.height ?? 0));
  const ctx = all.getContext('2d')!;
  if (kept) {
    ctx.drawImage(kept, 0, 0);
    // On the page, the pixels as they are now count.
    ctx.clearRect(0, 0, c.width, c.height);
  }
  ctx.drawImage(c, 0, 0);
  return all;
}

export const peekSurface = (layerId: Id) => surfaces.get(layerId) ?? null;

export function ctxOf(c: HTMLCanvasElement): CanvasRenderingContext2D {
  return c.getContext('2d', { willReadFrequently: true })!;
}

export function copySurface(fromId: Id, toId: Id, width: number, height: number) {
  const src = surfaces.get(fromId);
  const dst = getSurface(toId, width, height);
  const ctx = ctxOf(dst);
  ctx.clearRect(0, 0, dst.width, dst.height);
  if (src) ctx.drawImage(src, 0, 0);
  notifySurface(toId);
}

export function clearAllSurfaces() {
  surfaces.clear();
  offPage.clear();
}

export function clampRect(r: RasterRect, w: number, h: number): RasterRect | null {
  const x0 = Math.max(0, Math.floor(r.x));
  const y0 = Math.max(0, Math.floor(r.y));
  const x1 = Math.min(w, Math.ceil(r.x + r.w));
  const y1 = Math.min(h, Math.ceil(r.y + r.h));
  if (x1 <= x0 || y1 <= y0) return null;
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

/** Applies one side of a raster patch (0 = undo / before, 1 = redo / after). */
export function applyRasterPatch(p: RasterPatch, side: 0 | 1) {
  const c = surfaces.get(p.layerId);
  if (!c) return;
  ctxOf(c).putImageData(side === 0 ? p.before : p.after, p.rect.x, p.rect.y);
  notifySurface(p.layerId);
}

export async function surfaceToBlob(layerId: Id): Promise<Blob | null> {
  const c = wholeSurface(layerId);
  if (!c) return null;
  return new Promise((res) => c.toBlob((b) => res(b), 'image/png'));
}

export async function loadSurfaceFromBlob(layerId: Id, blob: Blob, width: number, height: number) {
  const bmp = await createImageBitmap(blob);
  const c = getSurface(layerId, width, height);
  const ctx = ctxOf(c);
  ctx.clearRect(0, 0, c.width, c.height);
  ctx.drawImage(bmp, 0, 0);
  offPage.delete(layerId);
  if (bmp.width > c.width || bmp.height > c.height) {
    const all = makeCanvas(bmp.width, bmp.height);
    all.getContext('2d')!.drawImage(bmp, 0, 0);
    offPage.set(layerId, all);
  }
  bmp.close();
  notifySurface(layerId);
}

export function isSurfaceEmpty(layerId: Id): boolean {
  const c = surfaces.get(layerId);
  if (!c) return true;
  const d = ctxOf(c).getImageData(0, 0, c.width, c.height).data;
  for (let i = 3; i < d.length; i += 4) if (d[i]) return false;
  return true;
}
