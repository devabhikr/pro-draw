import type { Vec2 } from '@/types/document';

export const vec = (x: number, y: number): Vec2 => ({ x, y });
export const add = (a: Vec2, b: Vec2): Vec2 => ({ x: a.x + b.x, y: a.y + b.y });
export const sub = (a: Vec2, b: Vec2): Vec2 => ({ x: a.x - b.x, y: a.y - b.y });
export const scale = (a: Vec2, s: number): Vec2 => ({ x: a.x * s, y: a.y * s });
export const dot = (a: Vec2, b: Vec2): number => a.x * b.x + a.y * b.y;
export const len = (a: Vec2): number => Math.hypot(a.x, a.y);
export const dist = (a: Vec2, b: Vec2): number => Math.hypot(a.x - b.x, a.y - b.y);
export const dist2 = (a: Vec2, b: Vec2): number => (a.x - b.x) ** 2 + (a.y - b.y) ** 2;
export const neg = (a: Vec2): Vec2 => ({ x: -a.x, y: -a.y });
export const lerp = (a: Vec2, b: Vec2, t: number): Vec2 => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });

export function normalize(a: Vec2): Vec2 {
  const l = len(a);
  return l < 1e-12 ? { x: 0, y: 0 } : { x: a.x / l, y: a.y / l };
}

/** Snap a vector to the nearest multiple of `stepDeg` degrees, keeping its length. */
export function snapAngle(v: Vec2, stepDeg = 45): Vec2 {
  const l = len(v);
  if (l === 0) return v;
  const step = (stepDeg * Math.PI) / 180;
  const a = Math.round(Math.atan2(v.y, v.x) / step) * step;
  return { x: Math.cos(a) * l, y: Math.sin(a) * l };
}

export const isZero = (v: Vec2 | null | undefined, eps = 1e-9): boolean => !v || (Math.abs(v.x) < eps && Math.abs(v.y) < eps);

export const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

export const round = (v: number, digits = 2): number => {
  const f = 10 ** digits;
  return Math.round(v * f) / f;
};
