/**
 * Smart hand tracing: a wobbly line drawn by hand over a picture snaps onto the
 * picture's own line (the middle of the dark ink next to it), and a line that is
 * almost straight becomes exactly straight. Pure functions (no DOM): the app
 * makes the ink mask from the picture's pixels and calls these.
 */
import type { Vec2 } from '@/types/document';
import { polyLength, resample } from './handSteps';

export interface InkMask {
  /** 1 = dark ink (a line of the picture). */
  mask: Uint8Array;
  W: number;
  H: number;
}

/** Ink pixels: dark enough and not see-through (RGBA data in document pixels). */
export function inkMask(data: Uint8ClampedArray, W: number, H: number, darkness = 170): InkMask {
  const mask = new Uint8Array(W * H);
  for (let i = 0, p = 0; i < mask.length; i++, p += 4) {
    if (data[p + 3] < 100) continue;
    const l = 0.299 * data[p] + 0.587 * data[p + 1] + 0.114 * data[p + 2];
    if (l < darkness) mask[i] = 1;
  }
  return { mask, W, H };
}

/** Combines several masks of the same size (any ink counts). */
export function mergeInk(a: InkMask | null, b: InkMask): InkMask {
  if (!a) return b;
  const mask = a.mask.slice();
  for (let i = 0; i < mask.length; i++) mask[i] |= b.mask[i];
  return { mask, W: a.W, H: a.H };
}

const inkAt = (k: InkMask, x: number, y: number) => {
  const xi = Math.round(x);
  const yi = Math.round(y);
  return xi >= 0 && yi >= 0 && xi < k.W && yi < k.H && k.mask[yi * k.W + xi] === 1;
};

/**
 * How far (along the normal n) the middle of the nearest ink line is from p,
 * looking up to `radius` each way. null when there is no ink that close.
 */
function inkOffset(k: InkMask, p: Vec2, n: Vec2, radius: number): number | null {
  const R = Math.ceil(radius);
  const on = (t: number) => inkAt(k, p.x + n.x * t, p.y + n.y * t);
  /** Last ink step from `from` going `dir` (the run's far edge). */
  const edge = (from: number, dir: number) => {
    let t = from;
    while (Math.abs(t - from) < R + 40 && on(t + dir)) t += dir;
    return t;
  };
  // Standing on the line: its middle is halfway between its two edges.
  if (on(0)) return (edge(0, 1) + edge(0, -1)) / 2;
  // Otherwise the nearest line either way.
  let best: number | null = null;
  for (const dir of [1, -1]) {
    for (let t = 1; t <= R; t++) {
      if (!on(t * dir)) continue;
      const mid = (t * dir + edge(t * dir, dir)) / 2;
      if (best === null || Math.abs(mid) < Math.abs(best)) best = mid;
      break;
    }
  }
  return best;
}

const median = (v: number[]) => {
  const s = v.slice().sort((a, b) => a - b);
  return s[s.length >> 1];
};

/**
 * Moves each point of a hand line onto the middle of the nearest picture line.
 * Returns the hand line unchanged when most of it is not near any picture line
 * (then the person is drawing something new, not tracing).
 */
export function snapToInk(raw: Vec2[], ink: InkMask, radius: number): { points: Vec2[]; snapped: boolean } {
  // Take out the hand's shake first: only the rough path is needed to find the picture line.
  const sp = Math.max(1.5, radius / 5);
  const first = snapPass(calm(resample(raw, sp), Math.max(2, Math.round(radius / sp))), ink, radius, 0.6);
  if (!first.snapped) return first;
  // Again from the snapped line: its direction is now the picture line's, so the middle is found exactly.
  const second = snapPass(first.points, ink, Math.max(3, radius / 3), 0.3);
  return second.snapped ? second : first;
}

/** Moving average over ±w points (ends stay put). */
function calm(pts: Vec2[], w: number): Vec2[] {
  const n = pts.length;
  return pts.map((p, i) => {
    const k = Math.min(w, i, n - 1 - i);
    if (k <= 0) return p;
    let x = 0;
    let y = 0;
    for (let j = i - k; j <= i + k; j++) {
      x += pts[j].x;
      y += pts[j].y;
    }
    return { x: x / (2 * k + 1), y: y / (2 * k + 1) };
  });
}

function snapPass(raw: Vec2[], ink: InkMask, radius: number, need: number): { points: Vec2[]; snapped: boolean } {
  const spacing = Math.max(1.5, radius / 5);
  const pts = resample(raw, spacing);
  if (pts.length < 3) return { points: raw, snapped: false };
  const n = pts.length;
  const reach = Math.max(2, Math.round(radius / spacing));
  const offs: (number | null)[] = [];
  const normals: Vec2[] = [];
  for (let i = 0; i < n; i++) {
    const a = pts[Math.max(0, i - reach)];
    const b = pts[Math.min(n - 1, i + reach)];
    const len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    const nm = { x: -(b.y - a.y) / len, y: (b.x - a.x) / len };
    normals.push(nm);
    offs.push(inkOffset(ink, pts[i], nm, radius));
  }
  const found = offs.filter((o) => o !== null).length;
  if (found < n * need) return { points: raw, snapped: false };
  // Fill gaps (a crossing, a break in the line) from the neighbours, then drop jumps onto another line.
  const filled = offs.slice() as (number | null)[];
  for (let i = 0; i < n; i++) {
    if (filled[i] !== null) continue;
    let j = i;
    while (j < n && offs[j] === null) j++;
    const left = i > 0 ? (filled[i - 1] as number) : null;
    const right = j < n ? (offs[j] as number) : null;
    for (let m = i; m < j; m++) {
      const f = (m - i + 1) / (j - i + 1);
      filled[m] = left !== null && right !== null ? left + (right - left) * f : (left ?? right ?? 0);
    }
    i = j - 1;
  }
  const w = Math.max(2, reach);
  const vals = filled as number[];
  const clean = vals.map((v, i) => {
    const m = median(vals.slice(Math.max(0, i - w), Math.min(n, i + w + 1)));
    return Math.abs(v - m) > radius * 0.5 ? m : v;
  });
  // A light smoothing of the offsets keeps the line from shaking on rough ink edges.
  const smooth = clean.map((_, i) => {
    let s = 0;
    let c = 0;
    for (let k = Math.max(0, i - 2); k <= Math.min(n - 1, i + 2); k++) {
      s += clean[k];
      c++;
    }
    return s / c;
  });
  return { points: pts.map((p, i) => ({ x: p.x + normals[i].x * smooth[i], y: p.y + normals[i].y * smooth[i] })), snapped: true };
}

/** Farthest distance of any point from the straight line between the ends. */
export function maxChordDistance(pts: Vec2[]): number {
  const a = pts[0];
  const b = pts[pts.length - 1];
  const L = Math.hypot(b.x - a.x, b.y - a.y);
  if (L === 0) return Infinity;
  let m = 0;
  for (const p of pts) m = Math.max(m, Math.abs((b.x - a.x) * (a.y - p.y) - (a.x - p.x) * (b.y - a.y)) / L);
  return m;
}

/** An almost-straight open line becomes exactly straight (its two ends kept). */
export function straighten(pts: Vec2[], tolerance: number): Vec2[] | null {
  if (pts.length < 2) return null;
  const a = pts[0];
  const b = pts[pts.length - 1];
  const len = polyLength(pts);
  const chord = Math.hypot(b.x - a.x, b.y - a.y);
  // Not a loop or a hook: the line goes mostly one way.
  if (chord < len * 0.9) return null;
  if (maxChordDistance(pts) > Math.max(tolerance, len * 0.025)) return null;
  const k = Math.max(2, Math.round(chord / 6));
  return Array.from({ length: k + 1 }, (_, i) => ({ x: a.x + ((b.x - a.x) * i) / k, y: a.y + ((b.y - a.y) * i) / k }));
}
