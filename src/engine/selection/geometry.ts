/** World-space geometry helpers for scene objects. */
import { layerLocked, layerShown } from '../document/groups';
import type { PathObject, ProjectDocument, SceneObject, Vec2 } from '@/types/document';
import { applyToPoint, fromTransform, invert, type Matrix } from '../math/matrix';
import { bounds as cubicBounds, nearestT, type Cubic, type Rect } from '../bezier/cubic';
import { emptyRect, geometryBounds, isEmptyRect, nearestOnPath, segments, toSvgPathData, unionRect } from '../paths/pathOps';

export const objectMatrix = (o: SceneObject): Matrix => fromTransform(o.transform);
export const objectInverse = (o: SceneObject): Matrix => invert(fromTransform(o.transform));

export const toLocal = (o: SceneObject, p: Vec2): Vec2 => applyToPoint(objectInverse(o), p);
export const toWorld = (o: SceneObject, p: Vec2): Vec2 => applyToPoint(objectMatrix(o), p);

/** Tight world-space axis-aligned bounds. */
export function worldBounds(o: SceneObject): Rect {
  const m = objectMatrix(o);
  const g = o.geometry;
  if (g.anchors.length === 1) {
    const p = applyToPoint(m, g.anchors[0]);
    return { minX: p.x, minY: p.y, maxX: p.x, maxY: p.y };
  }
  let r = emptyRect();
  for (const s of segments(g)) {
    const t = s.map((p) => applyToPoint(m, p)) as Cubic;
    r = unionRect(r, cubicBounds(t));
  }
  return r;
}

export function selectionBounds(doc: ProjectDocument, ids: string[]): Rect | null {
  let r = emptyRect();
  for (const id of ids) {
    const o = doc.objects[id];
    if (o) r = unionRect(r, worldBounds(o));
  }
  return isEmptyRect(r) ? null : r;
}

/** The 4 corners of the object's local bounding box, in world space (oriented box). */
export function orientedBox(o: SceneObject): { corners: [Vec2, Vec2, Vec2, Vec2]; local: Rect } {
  const local = geometryBounds(o.geometry);
  const m = objectMatrix(o);
  const corners: [Vec2, Vec2, Vec2, Vec2] = [
    applyToPoint(m, { x: local.minX, y: local.minY }),
    applyToPoint(m, { x: local.maxX, y: local.minY }),
    applyToPoint(m, { x: local.maxX, y: local.maxY }),
    applyToPoint(m, { x: local.minX, y: local.maxY }),
  ];
  return { corners, local };
}

export const rectsIntersect = (a: Rect, b: Rect) => a.minX <= b.maxX && a.maxX >= b.minX && a.minY <= b.maxY && a.maxY >= b.minY;
export const rectContainsPoint = (r: Rect, p: Vec2) => p.x >= r.minX && p.x <= r.maxX && p.y >= r.minY && p.y <= r.maxY;

export function normalizeRect(a: Vec2, b: Vec2): Rect {
  return { minX: Math.min(a.x, b.x), minY: Math.min(a.y, b.y), maxX: Math.max(a.x, b.x), maxY: Math.max(a.y, b.y) };
}

// ---------------------------------------------------------------------------
// Hit testing
// ---------------------------------------------------------------------------

let hitCtx: CanvasRenderingContext2D | null | undefined;
function getHitContext(): CanvasRenderingContext2D | null {
  if (hitCtx !== undefined) return hitCtx;
  try {
    hitCtx = typeof document !== 'undefined' ? document.createElement('canvas').getContext('2d') : null;
  } catch {
    hitCtx = null;
  }
  return hitCtx;
}

const pathCache = new WeakMap<object, Path2D>();
function path2d(o: PathObject): Path2D {
  let p = pathCache.get(o.geometry);
  if (!p) {
    p = new Path2D(toSvgPathData(o.geometry));
    pathCache.set(o.geometry, p);
  }
  return p;
}

export interface HitOptions {
  /** Tolerance in document units. */
  tolerance: number;
  /** Treat the inside of closed, unfilled shapes as hittable (fill tool, select tool). */
  interiorOfClosed?: boolean;
  /** Also treat open lines whose two ends meet (see `nearlyClosed`) as closed (fill tool). */
  nearlyClosed?: boolean;
}

/**
 * An open line whose two ends meet or almost meet, like a hand-drawn or traced
 * outline where the pen ends next to (or just past) where it started. Its
 * inside can be coloured: the gap is closed with a short straight edge.
 */
export function nearlyClosed(g: PathObject['geometry']): boolean {
  if (g.closed || g.anchors.length < 3) return false;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const a of g.anchors) {
    minX = Math.min(minX, a.x);
    minY = Math.min(minY, a.y);
    maxX = Math.max(maxX, a.x);
    maxY = Math.max(maxY, a.y);
  }
  const w = maxX - minX;
  const h = maxY - minY;
  // A thin line (nearly straight) has no inside, even if it doubles back.
  if (Math.min(w, h) < Math.max(w, h) * 0.08) return false;
  const a = g.anchors[0];
  const b = g.anchors[g.anchors.length - 1];
  return Math.hypot(a.x - b.x, a.y - b.y) <= Math.hypot(w, h) * 0.2;
}

/** Exact point-in-shape test using the browser's path rasterizer, with a geometric fallback. */
export function hitTestObject(o: SceneObject, p: Vec2, opts: HitOptions): boolean {
  if (!o.visible) return false;
  const b = worldBounds(o);
  const pad = opts.tolerance + o.stroke.width;
  if (p.x < b.minX - pad || p.x > b.maxX + pad || p.y < b.minY - pad || p.y > b.maxY + pad) return false;

  const testFill = o.fill.kind !== 'none' || (opts.interiorOfClosed && (o.geometry.closed || (opts.nearlyClosed && nearlyClosed(o.geometry))));
  const ctx = getHitContext();
  if (ctx) {
    const m = objectMatrix(o);
    const path = path2d(o);
    ctx.setTransform(m[0], m[1], m[2], m[3], m[4], m[5]);
    if (testFill && ctx.isPointInPath(path, p.x, p.y, o.fillRule)) return true;
    const avgScale = Math.max(1e-6, (Math.abs(o.transform.scaleX) + Math.abs(o.transform.scaleY)) / 2);
    const strokeW = o.stroke.paint.kind !== 'none' ? o.stroke.width : 0;
    ctx.lineWidth = Math.max(strokeW, (opts.tolerance * 2) / avgScale);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    const hit = ctx.isPointInStroke(path, p.x, p.y);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    return hit;
  }
  // Fallback (non-DOM environments): distance to outline only.
  const local = toLocal(o, p);
  return nearestOnPath(o.geometry, local, nearestT).distance <= opts.tolerance + o.stroke.width / 2;
}

/** Topmost hittable object at p, respecting layer order, visibility and locks. */
export function hitTestDocument(doc: ProjectDocument, p: Vec2, opts: HitOptions & { includeLocked?: boolean }): SceneObject | null {
  for (let li = doc.layerOrder.length - 1; li >= 0; li--) {
    const layer = doc.layers[doc.layerOrder[li]];
    if (!layer || !layerShown(doc, layer) || (layerLocked(doc, layer) && !opts.includeLocked)) continue;
    for (let oi = layer.objectIds.length - 1; oi >= 0; oi--) {
      const o = doc.objects[layer.objectIds[oi]];
      if (!o || (o.locked && !opts.includeLocked)) continue;
      if (hitTestObject(o, p, opts)) return o;
    }
  }
  return null;
}

/** All selectable objects whose world bounds intersect the rect. */
export function objectsInRect(doc: ProjectDocument, r: Rect): string[] {
  const out: string[] = [];
  for (const lid of doc.layerOrder) {
    const layer = doc.layers[lid];
    if (!layer || !layerShown(doc, layer) || layerLocked(doc, layer)) continue;
    for (const id of layer.objectIds) {
      const o = doc.objects[id];
      if (o && o.visible && !o.locked && rectsIntersect(worldBounds(o), r)) out.push(id);
    }
  }
  return out;
}
