import type { Vec2 } from '@/types/document';
import { dist2, lerp } from '../math/vec';

/** A cubic Bezier segment: start, control 1, control 2, end. */
export type Cubic = [Vec2, Vec2, Vec2, Vec2];

export interface Rect {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export function pointAt([p0, p1, p2, p3]: Cubic, t: number): Vec2 {
  const mt = 1 - t;
  const a = mt * mt * mt;
  const b = 3 * mt * mt * t;
  const c = 3 * mt * t * t;
  const d = t * t * t;
  return { x: a * p0.x + b * p1.x + c * p2.x + d * p3.x, y: a * p0.y + b * p1.y + c * p2.y + d * p3.y };
}

/** First derivative. */
export function derivativeAt([p0, p1, p2, p3]: Cubic, t: number): Vec2 {
  const mt = 1 - t;
  const a = 3 * mt * mt;
  const b = 6 * mt * t;
  const c = 3 * t * t;
  return {
    x: a * (p1.x - p0.x) + b * (p2.x - p1.x) + c * (p3.x - p2.x),
    y: a * (p1.y - p0.y) + b * (p2.y - p1.y) + c * (p3.y - p2.y),
  };
}

/** Second derivative. */
export function secondDerivativeAt([p0, p1, p2, p3]: Cubic, t: number): Vec2 {
  const mt = 1 - t;
  return {
    x: 6 * mt * (p2.x - 2 * p1.x + p0.x) + 6 * t * (p3.x - 2 * p2.x + p1.x),
    y: 6 * mt * (p2.y - 2 * p1.y + p0.y) + 6 * t * (p3.y - 2 * p2.y + p1.y),
  };
}

/** De Casteljau split at t. Returns [left, right]. */
export function split(c: Cubic, t: number): [Cubic, Cubic] {
  const [p0, p1, p2, p3] = c;
  const a = lerp(p0, p1, t);
  const b = lerp(p1, p2, t);
  const d = lerp(p2, p3, t);
  const e = lerp(a, b, t);
  const f = lerp(b, d, t);
  const m = lerp(e, f, t);
  return [
    [p0, a, e, m],
    [m, f, d, p3],
  ];
}

/** Roots in (0,1) of the derivative of one coordinate of a cubic. */
function extremaT(a: number, b: number, c: number, d: number): number[] {
  // derivative coefficients: 3[(b-a)(1-t)^2 + 2(c-b)(1-t)t + (d-c)t^2]
  const qa = -a + 3 * b - 3 * c + d;
  const qb = 2 * (a - 2 * b + c);
  const qc = b - a;
  const out: number[] = [];
  if (Math.abs(qa) < 1e-12) {
    if (Math.abs(qb) > 1e-12) out.push(-qc / qb);
  } else {
    const disc = qb * qb - 4 * qa * qc;
    if (disc >= 0) {
      const s = Math.sqrt(disc);
      out.push((-qb + s) / (2 * qa), (-qb - s) / (2 * qa));
    }
  }
  return out.filter((t) => t > 0 && t < 1);
}

/** Tight bounding box of a cubic (accounts for curve extrema, not just control points). */
export function bounds(c: Cubic): Rect {
  const ts = [0, 1, ...extremaT(c[0].x, c[1].x, c[2].x, c[3].x), ...extremaT(c[0].y, c[1].y, c[2].y, c[3].y)];
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const t of ts) {
    const p = pointAt(c, t);
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.x > maxX) maxX = p.x;
    if (p.y > maxY) maxY = p.y;
  }
  return { minX, minY, maxX, maxY };
}

/** Closest point on a cubic to `p`: coarse sampling followed by Newton refinement. */
export function nearestT(c: Cubic, p: Vec2, samples = 48): { t: number; point: Vec2; distance: number } {
  let bestT = 0;
  let best = Infinity;
  for (let i = 0; i <= samples; i++) {
    const t = i / samples;
    const d = dist2(pointAt(c, t), p);
    if (d < best) {
      best = d;
      bestT = t;
    }
  }
  let t = bestT;
  for (let i = 0; i < 8; i++) {
    const q = pointAt(c, t);
    const d1 = derivativeAt(c, t);
    const d2 = secondDerivativeAt(c, t);
    const diff = { x: q.x - p.x, y: q.y - p.y };
    const num = diff.x * d1.x + diff.y * d1.y;
    const den = d1.x * d1.x + d1.y * d1.y + diff.x * d2.x + diff.y * d2.y;
    if (Math.abs(den) < 1e-12) break;
    const nt = Math.min(1, Math.max(0, t - num / den));
    if (Math.abs(nt - t) < 1e-7) {
      t = nt;
      break;
    }
    t = nt;
  }
  const point = pointAt(c, t);
  const d = dist2(point, p);
  if (d > best) return { t: bestT, point: pointAt(c, bestT), distance: Math.sqrt(best) };
  return { t, point, distance: Math.sqrt(d) };
}

/** Approximate arc length by subdivision. */
export function length(c: Cubic, steps = 24): number {
  let l = 0;
  let prev = c[0];
  for (let i = 1; i <= steps; i++) {
    const p = pointAt(c, i / steps);
    l += Math.hypot(p.x - prev.x, p.y - prev.y);
    prev = p;
  }
  return l;
}

/** Samples the curve as a polyline (start point included, end point included). */
export function flatten(c: Cubic, tolerancePx = 0.5): Vec2[] {
  const l = length(c, 8);
  const n = Math.max(2, Math.min(256, Math.ceil(l / Math.max(0.1, tolerancePx * 4))));
  const out: Vec2[] = [];
  for (let i = 0; i <= n; i++) out.push(pointAt(c, i / n));
  return out;
}

export function isStraight(c: Cubic): boolean {
  const e = 1e-9;
  return dist2(c[0], c[1]) < e && dist2(c[2], c[3]) < e;
}
