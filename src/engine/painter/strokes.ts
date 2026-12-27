/**
 * Brush strokes the way a person paints a part: the edge first, then the inside in rows; thin
 * parts in one pull along their middle; hair in long pulls from the parting to the tips.
 * Between strokes the brush lifts and, when it can, travels above its own colour.
 */
import type { Vec2 } from '@/types/document';
import { joinChains, skeletonChains, skeletonize } from '../trace/cartoon';
import { contours } from '../trace/trace';
import { inside, nearest, parts, shrink, type Mask, type Part } from './grid';

export interface Stroke {
  pts: Vec2[];
  /** Brush radius at each point, px. */
  r: number[];
}

const gap = (a: Vec2, b: Vec2) => Math.hypot(a.x - b.x, a.y - b.y);

export function pathLength(p: Vec2[]): number {
  let l = 0;
  for (let i = 1; i < p.length; i++) l += gap(p[i - 1], p[i]);
  return l;
}

/** Points at even steps along a path (both ends kept). */
export function even(p: Vec2[], step: number): Vec2[] {
  const L = pathLength(p);
  if (p.length < 2 || L === 0) return p.length ? [p[0], { ...p[p.length - 1] }] : [];
  const n = Math.max(1, Math.round(L / step));
  const out: Vec2[] = [p[0]];
  let i = 1;
  let done = 0;
  for (let k = 1; k < n; k++) {
    const want = (k / n) * L;
    while (i < p.length - 1 && done + gap(p[i - 1], p[i]) < want) done += gap(p[i - 1], p[i++]);
    const s = gap(p[i - 1], p[i]) || 1;
    const t = Math.min(1, (want - done) / s);
    out.push({ x: p[i - 1].x + (p[i].x - p[i - 1].x) * t, y: p[i - 1].y + (p[i].y - p[i - 1].y) * t });
  }
  out.push(p[p.length - 1]);
  return out;
}

/** Rounds a path with a moving average over ±k points; the ends stay. */
export function soften(p: Vec2[], k: number): Vec2[] {
  if (p.length < 5 || k < 1) return p;
  return p.map((q, i) => {
    const m = Math.min(k, i, p.length - 1 - i);
    if (!m) return q;
    let x = 0;
    let y = 0;
    for (let j = i - m; j <= i + m; j++) {
      x += p[j].x;
      y += p[j].y;
    }
    return { x: x / (2 * m + 1), y: y / (2 * m + 1) };
  });
}

const flat = (pts: Vec2[], r: number): Stroke => ({ pts, r: pts.map(() => r) });

/** One stroke along the middle of each thin part. `extra` px are added to the brush so it reaches the edges. */
export function middleStrokes(mask: Mask, W: number, H: number, minLen: number, extra = 1.5): Stroke[] {
  const { chains } = skeletonChains(skeletonize(mask, W, H), W, H);
  const d = inside(mask, W, H);
  return joinChains(chains, W, Math.max(3, minLen * 0.5), minLen).map(({ pts }) => {
    const p = pts.map((i) => ({ x: i % W, y: (i / W) | 0 }));
    return { pts: p.length > 6 ? soften(p, 2) : p, r: pts.map((i) => d[i] + extra) };
  });
}

/** Back-and-forth rows inside a mask. A row that breaks in two starts new strokes, so the brush never crosses a gap. */
function rows(mask: Mask, W: number, H: number, step: number): Vec2[][] {
  const tilt = -0.16;
  const runsAt = (c: number): [number, number][] => {
    const out: [number, number][] = [];
    let s = -1;
    for (let x = 0; x <= W; x++) {
      const y = Math.round(c + x * tilt);
      const on = x < W && y >= 0 && y < H && mask[y * W + x];
      if (on && s < 0) s = x;
      if (!on && s >= 0) {
        if (x - s > 2) out.push([s, x - 1]);
        s = -1;
      }
    }
    return out;
  };
  interface Chain {
    last: [number, number];
    pts: Vec2[];
    right: boolean;
  }
  const all: Chain[] = [];
  let open: Chain[] = [];
  let y0 = H;
  let y1 = -1;
  for (let i = 0; i < mask.length; i++)
    if (mask[i]) {
      const c = ((i / W) | 0) - (i % W) * tilt;
      if (c < y0) y0 = c;
      if (c > y1) y1 = c;
    }
  if (y1 < y0) return [];
  const n = Math.max(1, Math.ceil((y1 - y0) / step));
  for (let k = 0; k <= n; k++) {
    const c = n ? y0 + ((k + (n === 1 ? 0.5 : 0)) * (y1 - y0)) / n : y0;
    const runs = runsAt(c);
    const next: Chain[] = [];
    for (const run of runs) {
      const hits = open.filter((o) => o.last[0] <= run[1] && o.last[1] >= run[0]);
      const only = hits.length === 1 && runs.filter((q) => hits[0].last[0] <= q[1] && hits[0].last[1] >= q[0]).length === 1 ? hits[0] : null;
      const chain = only ?? { last: run, pts: [], right: true };
      if (!only) all.push(chain);
      const a = { x: run[0], y: c + run[0] * tilt };
      const b = { x: run[1], y: c + run[1] * tilt };
      chain.pts.push(...(chain.right ? [a, b] : [b, a]));
      chain.right = !chain.right;
      chain.last = run;
      next.push(chain);
    }
    open = next;
  }
  return all.map((c) => c.pts).filter((p) => p.length > 1);
}

/** Pixels of `mask` that no stroke reaches. */
function missed(mask: Mask, W: number, H: number, strokes: Stroke[]): Mask {
  const left = mask.slice();
  for (const s of strokes) stamp(s, W, H, (i) => (left[i] = 0));
  return left;
}

/** Calls `hit` for each pixel under the brush, in painting order. `at` gets the point's number. */
export function stamp(s: Stroke, W: number, H: number, hit: (i: number, at: number) => void) {
  let last: Vec2 | null = null;
  for (let k = 0; k < s.pts.length; k++) {
    const p = s.pts[k];
    const r = s.r[k];
    if (last && k < s.pts.length - 1 && gap(last, p) < Math.max(1, r * 0.12)) continue;
    last = p;
    const y0 = Math.max(0, Math.ceil(p.y - r));
    const y1 = Math.min(H - 1, Math.floor(p.y + r));
    for (let y = y0; y <= y1; y++) {
      const hw = Math.sqrt(Math.max(0, r * r - (y - p.y) * (y - p.y)));
      const x0 = Math.max(0, Math.ceil(p.x - hw));
      const x1 = Math.min(W - 1, Math.floor(p.x + hw));
      for (let x = x0; x <= x1; x++) hit(y * W + x, k);
    }
  }
}

/** Strokes that fill one connected part: edge first, then rows, then the corners with a smaller brush. */
export function fillPart(part: Part, W: number, R: number, depth = 0): Stroke[] {
  // Work on a small copy around the part.
  const pad = 2;
  const w = part.x1 - part.x0 + 1 + pad * 2;
  const h = part.y1 - part.y0 + 1 + pad * 2;
  const ox = part.x0 - pad;
  const oy = part.y0 - pad;
  const m = new Uint8Array(w * h);
  for (const i of part.px) m[(((i / W) | 0) - oy) * w + (i % W) - ox] = 1;
  const d = inside(m, w, h);
  let max = 0;
  let at = 0;
  for (let i = 0; i < d.length; i++) if (d[i] > max) (max = d[i]), (at = i);
  let out: Stroke[] = [];
  if (max <= R * 1.2) {
    out = middleStrokes(m, w, h, Math.max(4, Math.min(24, max * 1.5)));
    // A small round part: one dab with a little pull.
    if (!out.length) {
      const c = { x: at % w, y: (at / w) | 0 };
      out = [flat([{ x: c.x - max * 0.35, y: c.y }, { x: c.x + max * 0.35, y: c.y }], max + 1.5)];
    }
  } else {
    const start = { x: part.x - ox, y: 0 };
    const loops = contours(shrink(m, w, h, R * 0.85), w, h).filter((l) => pathLength(l) > R * 1.5);
    loops.sort((a, b) => pathLength(b) - pathLength(a));
    for (const l of loops) {
      let k = 0;
      for (let i = 1; i < l.length; i++) if (gap(l[i], start) < gap(l[k], start)) k = i;
      out.push(flat(soften(even([...l.slice(k), ...l.slice(0, k + 1)], 4), Math.max(2, Math.round(R / 7))), R));
    }
    for (const p of rows(shrink(m, w, h, R * 1.5), w, h, R * 1.45)) out.push(flat(soften(even(p, 4), Math.max(1, Math.round(R / 10))), R));
    out = orderStrokes(out, null, 1e9);
  }
  if (depth < 3 && max > 4) {
    const rest = parts(missed(m, w, h, out), w, h, Math.max(10, R * R * 0.12));
    if (rest.length) out.push(...orderStrokes(rest.flatMap((q) => fillPart(q, w, Math.max(3, R * 0.55), depth + 1)), out.length ? out[out.length - 1].pts.at(-1)! : null, R));
  }
  for (const s of out) s.pts = s.pts.map((p) => ({ x: p.x + ox, y: p.y + oy }));
  return out;
}

/**
 * Puts strokes in a natural order: always on to the nearest one. `turn` is how much farther (px) a
 * stroke's natural start may be before it is painted from its other end instead.
 */
export function orderStrokes(strokes: Stroke[], from: Vec2 | null, turn: number, cost?: (a: Vec2, s: Stroke) => number): Stroke[] {
  const left = [...strokes];
  const out: Stroke[] = [];
  let at = from;
  while (left.length) {
    let best = 0;
    let bestCost = Infinity;
    let flip = false;
    for (let i = 0; i < left.length; i++) {
      const s = left[i];
      const a = s.pts[0];
      const b = s.pts[s.pts.length - 1];
      const extra = at && cost ? cost(at, s) : 0;
      const ca = (at ? gap(at, a) : a.y + a.x * 0.3) + extra;
      const cb = (at ? gap(at, b) : b.y + b.x * 0.3) + turn + extra;
      if (ca < bestCost) (best = i), (bestCost = ca), (flip = false);
      if (cb < bestCost) (best = i), (bestCost = cb), (flip = true);
    }
    const s = left.splice(best, 1)[0];
    const t = flip ? { pts: [...s.pts].reverse(), r: [...s.r].reverse() } : s;
    out.push(t);
    at = t.pts[t.pts.length - 1];
  }
  return out;
}

/** A person pulls the brush down, or to the right for a flat line. */
export function naturalWay(s: Stroke): Stroke {
  const a = s.pts[0];
  const b = s.pts[s.pts.length - 1];
  const wide = Math.abs(b.x - a.x) > Math.abs(b.y - a.y);
  return (wide ? b.x < a.x : b.y < a.y) ? { pts: [...s.pts].reverse(), r: [...s.r].reverse() } : s;
}

/**
 * Hair: pulls that run side by side from the parting to the tips. A smooth field goes from 0 at the
 * face side to 1 at the outer side; each stroke follows one level of it. Null when the shape does
 * not have both sides (then it is filled like any other part).
 */
export function hairStrokes(half: Mask, W: number, H: number, innerSide: (i: number) => boolean, root: (x: number, y: number) => boolean, n: number, R: number): Stroke[] | null {
  const q = Math.max(3, Math.round(Math.max(W, H) / 260));
  const w = Math.floor(W / q);
  const h = Math.floor(H / q);
  const on = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) on[y * w + x] = half[y * q * W + x * q];
  const F = new Float32Array(w * h).fill(0.5);
  // What each side of a cell is: another cell, a fixed 0 or 1, or a free end.
  const cells: number[] = [];
  const fixed = new Float32Array(w * h);
  const count = new Uint8Array(w * h);
  let ins = 0;
  let outs = 0;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (!on[i]) continue;
      cells.push(i);
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const X = x + dx;
        const Y = y + dy;
        if (X < 0 || Y < 0 || X >= w || Y >= h) continue;
        if (on[Y * w + X]) {
          count[i]++;
          continue;
        }
        if (root(X * q, Y * q)) continue;
        count[i]++;
        if (innerSide(Y * q * W + X * q)) ins++;
        else {
          outs++;
          fixed[i]++;
        }
      }
    }
  if (ins < 8 || outs < 8 || cells.length < 60) return null;
  for (let it = 0; it < 900; it++) {
    let move = 0;
    for (const i of cells) {
      if (!count[i]) continue;
      let s = fixed[i];
      const x = i % w;
      if (x < w - 1 && on[i + 1]) s += F[i + 1];
      if (x > 0 && on[i - 1]) s += F[i - 1];
      if (i + w < on.length && on[i + w]) s += F[i + w];
      if (i >= w && on[i - w]) s += F[i - w];
      const step = 1.9 * (s / count[i] - F[i]);
      F[i] += step;
      if (Math.abs(step) > move) move = Math.abs(step);
    }
    if (move < 1e-4) break;
  }
  const out: Stroke[] = [];
  for (let k = 0; k < n; k++) {
    const line = levelLine(F, on, w, h, (k + 0.5) / n);
    if (line.length < 6) continue;
    let p = line.map((v) => ({ x: v.x * q, y: v.y * q }));
    if (p[0].y > p[p.length - 1].y) p.reverse();
    p = soften(even(p, 4), 14);
    const r = p.map((v) => {
      const x = Math.min(w - 2, Math.max(1, Math.round(v.x / q)));
      const y = Math.min(h - 2, Math.max(1, Math.round(v.y / q)));
      const at = (X: number, Y: number) => (on[Y * w + X] ? F[Y * w + X] : F[y * w + x]);
      const g = Math.hypot(at(x + 1, y) - at(x - 1, y), at(x, y + 1) - at(x, y - 1)) / 2 / q;
      return Math.max(R * 0.7, Math.min(R * 1.5, 0.8 / (n * Math.max(g, 1e-5))));
    });
    // Even out the brush width along the pull.
    out.push({ pts: p, r: r.map((_, i) => { let s = 0; let c = 0; for (let j = Math.max(0, i - 8); j <= Math.min(r.length - 1, i + 8); j++) (s += r[j]), c++; return s / c; }) });
  }
  return out.length ? out : null;
}

/** The longest line where a field has this value (marching squares over whole cells only). */
function levelLine(F: Float32Array, on: Mask, w: number, h: number, v: number): Vec2[] {
  // Crossings live on grid edges: right edges are 2i, down edges are 2i+1.
  const at = new Map<number, Vec2>();
  const link = new Map<number, number[]>();
  const cross = (i: number, down: boolean): number | null => {
    const j = down ? i + w : i + 1;
    if (F[i] < v === F[j] < v) return null;
    const key = i * 2 + (down ? 1 : 0);
    if (!at.has(key)) {
      const t = (v - F[i]) / (F[j] - F[i]);
      const x = i % w;
      const y = (i / w) | 0;
      at.set(key, down ? { x, y: y + t } : { x: x + t, y });
    }
    return key;
  };
  for (let y = 0; y < h - 1; y++)
    for (let x = 0; x < w - 1; x++) {
      const i = y * w + x;
      if (!on[i] || !on[i + 1] || !on[i + w] || !on[i + w + 1]) continue;
      const c = [cross(i, false), cross(i + 1, true), cross(i + w, false), cross(i, true)].filter((k): k is number => k !== null);
      for (let k = 0; k + 1 < c.length; k += 2) {
        (link.get(c[k]) ?? link.set(c[k], []).get(c[k])!).push(c[k + 1]);
        (link.get(c[k + 1]) ?? link.set(c[k + 1], []).get(c[k + 1])!).push(c[k]);
      }
    }
  const seen = new Set<number>();
  let best: number[] = [];
  const walk = (s: number) => {
    const p = [s];
    seen.add(s);
    for (;;) {
      const n = link.get(p[p.length - 1])!.find((k) => !seen.has(k));
      if (n === undefined) return p;
      seen.add(n);
      p.push(n);
    }
  };
  const keys = [...link.keys()];
  for (const s of [...keys.filter((k) => link.get(k)!.length === 1), ...keys]) {
    if (seen.has(s)) continue;
    const p = walk(s);
    if (p.length > best.length) best = p;
  }
  return best.map((k) => at.get(k)!);
}

/** Finds a way for the lifted brush that stays above its own colour (straight when nothing is in the way). */
export function makeRouter(region: Mask, W: number, H: number) {
  const q = Math.max(4, Math.round(Math.max(W, H) / 150));
  const w = Math.ceil(W / q);
  const h = Math.ceil(H / q);
  const cost = new Float32Array(w * h);
  const own = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) own[y * w + x] = region[Math.min(H - 1, y * q + (q >> 1)) * W + Math.min(W - 1, x * q + (q >> 1))];
  const deep = inside(own, w, h);
  for (let i = 0; i < cost.length; i++) cost[i] = !own[i] ? 40 : deep[i] > 3 ? 1 : 3;
  const cell = (p: Vec2) => Math.min(h - 1, Math.max(0, Math.floor(p.y / q))) * w + Math.min(w - 1, Math.max(0, Math.floor(p.x / q)));
  return (a: Vec2, b: Vec2): Vec2[] => {
    const n = Math.max(2, Math.ceil(gap(a, b) / 4));
    let free = true;
    for (let i = 0; i <= n && free; i++) {
      const x = Math.min(W - 1, Math.max(0, Math.round(a.x + ((b.x - a.x) * i) / n)));
      const y = Math.min(H - 1, Math.max(0, Math.round(a.y + ((b.y - a.y) * i) / n)));
      if (!region[y * W + x]) free = false;
    }
    if (free) return [a, b];
    const s = cell(a);
    const e = cell(b);
    const D = new Float64Array(w * h).fill(Infinity);
    const prev = new Int32Array(w * h).fill(-1);
    // Bucket queue: costs are small numbers.
    const heap: [number, number][] = [[0, s]];
    D[s] = 0;
    while (heap.length) {
      const [d, i] = pop(heap);
      if (i === e) break;
      if (d > D[i]) continue;
      const x = i % w;
      const y = (i / w) | 0;
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++) {
          const X = x + dx;
          const Y = y + dy;
          if ((!dx && !dy) || X < 0 || Y < 0 || X >= w || Y >= h) continue;
          const j = Y * w + X;
          const nd = d + ((cost[i] + cost[j]) / 2) * (dx && dy ? 1.414 : 1);
          if (nd < D[j]) {
            D[j] = nd;
            prev[j] = i;
            push(heap, [nd, j]);
          }
        }
    }
    const back: Vec2[] = [];
    for (let i = prev[e]; i >= 0 && i !== s; i = prev[i]) back.push({ x: (i % w) * q + q / 2, y: ((i / w) | 0) * q + q / 2 });
    return soften(even([a, ...back.reverse(), b], 5), 8);
  };
}

function push(h: [number, number][], v: [number, number]) {
  let i = h.push(v) - 1;
  while (i) {
    const p = (i - 1) >> 1;
    if (h[p][0] <= h[i][0]) break;
    [h[p], h[i]] = [h[i], h[p]];
    i = p;
  }
}

function pop(h: [number, number][]): [number, number] {
  const top = h[0];
  const last = h.pop()!;
  if (h.length) {
    h[0] = last;
    for (let i = 0; ; ) {
      let c = i * 2 + 1;
      if (c >= h.length) break;
      if (c + 1 < h.length && h[c + 1][0] < h[c][0]) c++;
      if (h[i][0] <= h[c][0]) break;
      [h[c], h[i]] = [h[i], h[c]];
      i = c;
    }
  }
  return top;
}

/** When each pixel of a part gets its paint, and where the brush is: rows of t, x, y, lift. */
export interface Painted {
  time: Float32Array;
  path: number[];
  length: number;
}

export interface Pace {
  /** Painting and travelling speed, px per second. */
  paint: number;
  move: number;
  /** Shortest stroke and shortest lift, seconds. */
  minPaint: number;
  minMove: number;
}

export function paintStrokes(strokes: Stroke[], mask: Mask, W: number, H: number, pace: Pace, route: ((a: Vec2, b: Vec2) => Vec2[]) | null): Painted {
  const time = new Float32Array(W * H).fill(Infinity);
  const path: number[] = [];
  let t = 0;
  let last: Vec2 | null = null;
  for (const s0 of strokes) {
    const pts = even(s0.pts, 3);
    const s: Stroke = { pts, r: pts.map((_, i) => s0.r[Math.round((i / Math.max(1, pts.length - 1)) * (s0.r.length - 1))]) };
    if (last) {
      const way = even(route ? route(last, pts[0]) : [last, pts[0]], 5);
      const L = pathLength(way);
      const d = Math.max(pace.minMove, L / pace.move);
      const high = Math.min(1, 0.25 + L / (W * 0.14));
      const n = 24;
      for (let k = 1; k <= n; k++) {
        const u = k / n;
        const e = u * u * (3 - 2 * u) * (way.length - 1);
        const i = Math.min(way.length - 2, Math.floor(e));
        path.push(t + u * d, way[i].x + (way[i + 1].x - way[i].x) * (e - i), way[i].y + (way[i + 1].y - way[i].y) * (e - i), k === n ? 0 : Math.min(1, Math.sin(Math.PI * u) * 1.6) * high);
      }
      t += d;
    }
    const d = Math.max(pace.minPaint, pathLength(pts) / pace.paint);
    // Slow at both ends of a stroke, like a hand.
    const when = pts.map((_, i) => {
      const u = i / Math.max(1, pts.length - 1);
      return t + d * (0.7 * u + 0.3 * (0.5 - Math.sin(Math.asin(1 - 2 * u) / 3)));
    });
    pts.forEach((p, i) => path.push(when[i], p.x, p.y, 0));
    stamp(s, W, H, (i, k) => {
      if (mask[i] && time[i] === Infinity) time[i] = when[k];
    });
    t += d + 0.02;
    last = pts[pts.length - 1];
  }
  // Pixels no stroke reached get their paint together with the nearest painted one.
  const done = new Uint8Array(W * H);
  let any = false;
  for (let i = 0; i < done.length; i++) if (time[i] < Infinity) (done[i] = 1), (any = true);
  if (any) {
    const { index } = nearest(done, W, H);
    for (let i = 0; i < done.length; i++) if (mask[i] && !done[i]) time[i] = time[index[i]];
  } else for (let i = 0; i < done.length; i++) if (mask[i]) time[i] = 0;
  return { time, path, length: t + 0.05 };
}
