/**
 * Least-squares cubic Bezier curve fitting (Philip J. Schneider,
 * "An Algorithm for Automatically Fitting Digitized Curves", Graphics Gems 1990).
 *
 * Used by path simplification (and later by the vector pencil) to turn a dense
 * polyline into a few smooth Bezier segments within an error tolerance.
 */
import type { Vec2 } from '@/types/document';
import { add, dist, dot, normalize, scale, sub } from '../math/vec';
import { derivativeAt, pointAt, secondDerivativeAt, type Cubic } from './cubic';

export function fitCurve(points: Vec2[], maxError: number): Cubic[] {
  const pts = dedupe(points);
  if (pts.length < 2) return [];
  const leftTangent = normalize(sub(pts[1], pts[0]));
  const rightTangent = normalize(sub(pts[pts.length - 2], pts[pts.length - 1]));
  return fitCubic(pts, leftTangent, rightTangent, Math.max(1e-4, maxError));
}

function dedupe(points: Vec2[]): Vec2[] {
  const out: Vec2[] = [];
  for (const p of points) {
    const last = out[out.length - 1];
    if (!last || dist(last, p) > 1e-6) out.push(p);
  }
  return out;
}

function fitCubic(pts: Vec2[], tHat1: Vec2, tHat2: Vec2, error: number, depth = 0): Cubic[] {
  if (pts.length === 2) {
    const d = dist(pts[0], pts[1]) / 3;
    return [[pts[0], add(pts[0], scale(tHat1, d)), add(pts[1], scale(tHat2, d)), pts[1]]];
  }

  let u = chordLengthParameterize(pts);
  let bez = generateBezier(pts, u, tHat1, tHat2);
  let [maxError, splitPoint] = computeMaxError(pts, bez, u);
  if (maxError < error) return [bez];

  if (maxError < error * 4) {
    for (let i = 0; i < 20; i++) {
      const uPrime = reparameterize(bez, pts, u);
      bez = generateBezier(pts, uPrime, tHat1, tHat2);
      [maxError, splitPoint] = computeMaxError(pts, bez, uPrime);
      if (maxError < error) return [bez];
      u = uPrime;
    }
  }

  if (depth > 32) return [bez];

  let center = sub(pts[splitPoint - 1], pts[splitPoint + 1]);
  if (Math.abs(center.x) < 1e-9 && Math.abs(center.y) < 1e-9) {
    const d = sub(pts[splitPoint - 1], pts[splitPoint]);
    center = { x: -d.y, y: d.x };
  }
  const tHatCenter = normalize(center);
  const left = fitCubic(pts.slice(0, splitPoint + 1), tHat1, tHatCenter, error, depth + 1);
  const right = fitCubic(pts.slice(splitPoint), scale(tHatCenter, -1), tHat2, error, depth + 1);
  return [...left, ...right];
}

function chordLengthParameterize(pts: Vec2[]): number[] {
  const u = [0];
  for (let i = 1; i < pts.length; i++) u.push(u[i - 1] + dist(pts[i], pts[i - 1]));
  const total = u[u.length - 1] || 1;
  return u.map((v) => v / total);
}

function generateBezier(pts: Vec2[], u: number[], tHat1: Vec2, tHat2: Vec2): Cubic {
  const first = pts[0];
  const last = pts[pts.length - 1];
  let c00 = 0;
  let c01 = 0;
  let c11 = 0;
  let x0 = 0;
  let x1 = 0;
  for (let i = 0; i < pts.length; i++) {
    const t = u[i];
    const mt = 1 - t;
    const b0 = mt * mt * mt;
    const b1 = 3 * mt * mt * t;
    const b2 = 3 * mt * t * t;
    const b3 = t * t * t;
    const a0 = scale(tHat1, b1);
    const a1 = scale(tHat2, b2);
    c00 += dot(a0, a0);
    c01 += dot(a0, a1);
    c11 += dot(a1, a1);
    const tmp = sub(pts[i], add(scale(first, b0 + b1), scale(last, b2 + b3)));
    x0 += dot(a0, tmp);
    x1 += dot(a1, tmp);
  }
  const det = c00 * c11 - c01 * c01;
  let alphaL = det === 0 ? 0 : (x0 * c11 - x1 * c01) / det;
  let alphaR = det === 0 ? 0 : (c00 * x1 - c01 * x0) / det;
  const segLength = dist(first, last);
  const eps = 1e-6 * segLength;
  if (alphaL < eps || alphaR < eps) {
    alphaL = alphaR = segLength / 3;
  }
  return [first, add(first, scale(tHat1, alphaL)), add(last, scale(tHat2, alphaR)), last];
}

function reparameterize(bez: Cubic, pts: Vec2[], u: number[]): number[] {
  return u.map((t, i) => {
    const d = sub(pointAt(bez, t), pts[i]);
    const d1 = derivativeAt(bez, t);
    const d2 = secondDerivativeAt(bez, t);
    const num = dot(d, d1);
    const den = dot(d1, d1) + dot(d, d2);
    if (Math.abs(den) < 1e-12) return t;
    return Math.min(1, Math.max(0, t - num / den));
  });
}

function computeMaxError(pts: Vec2[], bez: Cubic, u: number[]): [number, number] {
  let maxDist = 0;
  let splitPoint = Math.floor(pts.length / 2);
  for (let i = 1; i < pts.length - 1; i++) {
    const d = dist(pointAt(bez, u[i]), pts[i]);
    if (d > maxDist) {
      maxDist = d;
      splitPoint = i;
    }
  }
  return [maxDist, Math.max(1, Math.min(pts.length - 2, splitPoint))];
}
