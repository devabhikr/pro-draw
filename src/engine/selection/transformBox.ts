/** Transform box handles for a single selected object (oriented with the object). */
import type { SceneObject, Transform, Vec2 } from '@/types/document';
import { applyToPoint, fromTransform, rotationMatrix, applyToVector } from '../math/matrix';
import { dist, normalize, sub } from '../math/vec';
import { geometryBounds } from '../paths/pathOps';
import type { Rect } from '../bezier/cubic';

export interface BoxHandle {
  kind: 'scale' | 'rotate';
  /** Normalized position on the local bbox (0, 0.5, 1). */
  hx: number;
  hy: number;
  pos: Vec2;
}

const SCALE_POSITIONS: [number, number][] = [
  [0, 0],
  [0.5, 0],
  [1, 0],
  [1, 0.5],
  [1, 1],
  [0.5, 1],
  [0, 1],
  [0, 0.5],
];

export function localPoint(r: Rect, hx: number, hy: number): Vec2 {
  return { x: r.minX + (r.maxX - r.minX) * hx, y: r.minY + (r.maxY - r.minY) * hy };
}

/** rotateOffset is in document units (screen px / zoom). */
export function boxHandles(o: SceneObject, rotateOffset: number): BoxHandle[] {
  const r = geometryBounds(o.geometry);
  if (!Number.isFinite(r.minX)) return [];
  const m = fromTransform(o.transform);
  const out: BoxHandle[] = SCALE_POSITIONS.map(([hx, hy]) => ({ kind: 'scale', hx, hy, pos: applyToPoint(m, localPoint(r, hx, hy)) }));
  const topMid = applyToPoint(m, localPoint(r, 0.5, 0));
  const center = applyToPoint(m, localPoint(r, 0.5, 0.5));
  let up = normalize(sub(topMid, center));
  if (up.x === 0 && up.y === 0) up = applyToVector(rotationMatrix(o.transform.rotation), { x: 0, y: -1 });
  out.push({ kind: 'rotate', hx: 0.5, hy: 0, pos: { x: topMid.x + up.x * rotateOffset, y: topMid.y + up.y * rotateOffset } });
  return out;
}

export function hitBoxHandle(handles: BoxHandle[], p: Vec2, tol: number): BoxHandle | null {
  let best: BoxHandle | null = null;
  let bd = tol;
  for (const h of handles) {
    const d = dist(h.pos, p);
    if (d <= bd) {
      bd = d;
      best = h;
    }
  }
  return best;
}

/**
 * New transform when dragging scale handle (hx, hy) to world point p, keeping the
 * opposite handle fixed. Works for rotated objects.
 */
export function scaleTransform(o: SceneObject, t0: Transform, hx: number, hy: number, p: Vec2, uniform: boolean, fromCenter: boolean): Transform {
  const r = geometryBounds(o.geometry);
  const h = localPoint(r, hx, hy);
  const ox = fromCenter ? 0.5 : 1 - hx;
  const oy = fromCenter ? 0.5 : 1 - hy;
  const o2 = localPoint(r, ox, oy);
  const rinv = rotationMatrix(-t0.rotation);
  const q = applyToVector(rinv, sub(p, { x: t0.x, y: t0.y })); // mouse in rotated, unscaled frame
  let sx = t0.scaleX;
  let sy = t0.scaleY;
  if (hx !== 0.5 || fromCenter) {
    const denom = h.x - o2.x;
    if (Math.abs(denom) > 1e-9) sx = (q.x - t0.scaleX * o2.x) / denom;
  }
  if (hy !== 0.5 || fromCenter) {
    const denom = h.y - o2.y;
    if (Math.abs(denom) > 1e-9) sy = (q.y - t0.scaleY * o2.y) / denom;
  }
  if (fromCenter && hx === 0.5) sx = t0.scaleX;
  if (fromCenter && hy === 0.5) sy = t0.scaleY;
  if (uniform) {
    const rx = sx / t0.scaleX;
    const ry = sy / t0.scaleY;
    const isCorner = hx !== 0.5 && hy !== 0.5;
    const k = isCorner ? (Math.abs(rx) > Math.abs(ry) ? rx : ry) : hx !== 0.5 ? rx : ry;
    sx = t0.scaleX * k;
    sy = t0.scaleY * k;
  }
  const minS = 0.001;
  if (Math.abs(sx) < minS) sx = sx < 0 ? -minS : minS;
  if (Math.abs(sy) < minS) sy = sy < 0 ? -minS : minS;
  // Keep the anchor point o2 fixed in world space.
  const rot = rotationMatrix(t0.rotation);
  const before = applyToVector(rot, { x: t0.scaleX * o2.x, y: t0.scaleY * o2.y });
  const after = applyToVector(rot, { x: sx * o2.x, y: sy * o2.y });
  return { ...t0, scaleX: sx, scaleY: sy, x: t0.x + before.x - after.x, y: t0.y + before.y - after.y };
}

/** Rotates around the bbox centre so that the centre stays fixed. */
export function rotateTransform(o: SceneObject, t0: Transform, deg: number): Transform {
  const r = geometryBounds(o.geometry);
  const c = localPoint(r, 0.5, 0.5);
  const m0 = fromTransform(t0);
  const world = applyToPoint(m0, c);
  const t1 = { ...t0, rotation: normalizeDeg(deg) };
  const m1 = fromTransform(t1);
  const moved = applyToPoint(m1, c);
  return { ...t1, x: t1.x + world.x - moved.x, y: t1.y + world.y - moved.y };
}

export const normalizeDeg = (d: number) => {
  let v = d % 360;
  if (v > 180) v -= 360;
  if (v <= -180) v += 360;
  return Math.round(v * 1000) / 1000;
};

export function centerOf(o: SceneObject): Vec2 {
  const r = geometryBounds(o.geometry);
  return applyToPoint(fromTransform(o.transform), localPoint(r, 0.5, 0.5));
}
