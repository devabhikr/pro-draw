/**
 * Raster → vector auto-tracing (runs in a Web Worker, see trace.worker.ts).
 *
 * 1. Classify pixels as ink (luminance threshold over white, or Sobel edges),
 *    optionally in several luminance bands ("levels") for posterized colour.
 * 2. Follow the boundaries between ink and background pixels into closed
 *    contours (outer outlines run clockwise, holes counter-clockwise).
 * 3. Drop contours smaller than the noise area, smooth away the pixel
 *    staircase, find real corners, and fit cubic Beziers between them
 *    (Schneider fitting from bezier/fit.ts).
 * 4. Attach each hole to the smallest outline that contains it, producing
 *    compound shapes (even-odd fill) with an average colour from the image.
 *
 * Pure functions with no DOM access, so they are unit-testable and worker-safe.
 */
import type { Anchor, Vec2 } from '@/types/document';
import { fitCurve } from '../bezier/fit';
import type { Cubic } from '../bezier/cubic';

export interface TraceOptions {
  /** colors: one shape per colour region (k-means palette); shapes: luminance threshold; edges: Sobel edges. */
  mode: 'colors' | 'shapes' | 'edges';
  /** Colours mode: palette size including the background colour. */
  colors: number;
  /** Shapes: luminance below this is ink (0..255). Edges: edge strength above this is ink. */
  threshold: number;
  /** Shapes mode: number of luminance bands (1 = single threshold). */
  levels: number;
  invert: boolean;
  /** Minimum contour area in traced pixels; smaller specks are dropped. */
  noise: number;
  /** 0..1: how much the pixel staircase is smoothed before fitting. */
  smoothing: number;
  /** 0..1: curve fitting accuracy (higher keeps more detail and more nodes). */
  detail: number;
  /** Corner angle in degrees; sharper turns become corner nodes. */
  cornerAngle: number;
  /**
   * Line art / edges only. true: each ink line becomes ONE open stroke along
   * its middle (single line). false: each line becomes a closed shape with an
   * edge on both sides (double line / outline).
   */
  centerline: boolean;
}

export const DEFAULT_TRACE: TraceOptions = { mode: 'colors', colors: 8, threshold: 128, levels: 1, invert: false, noise: 12, smoothing: 0.5, detail: 0.5, cornerAngle: 70, centerline: true };

export interface TraceImage {
  data: Uint8ClampedArray;
  width: number;
  height: number;
}

export interface TracedShape {
  outer: Anchor[];
  holes: Anchor[][];
  color: string;
  /** Band index (0 = lightest / bottom). */
  level: number;
  /**
   * Set for single-line (centerline) traces: `outer` is a stroke, not a filled
   * outline. `width` is the measured ink thickness in document px.
   */
  line?: { width: number; closed: boolean };
}

export interface Placement {
  /** Document = offset + traced * scale. */
  scale: number;
  offset: Vec2;
}

let nextId = 0;
const aid = () => `a${Date.now().toString(36)}t${(nextId++).toString(36)}`;

// ---------------------------------------------------------------- classification

/** Luminance composited over white (transparent pixels read as background). */
export function luminance(img: TraceImage): Float32Array {
  const { data, width, height } = img;
  const out = new Float32Array(width * height);
  for (let i = 0, p = 0; p < out.length; p++, i += 4) {
    const a = data[i + 3] / 255;
    const l = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
    out[p] = l * a + 255 * (1 - a);
  }
  return out;
}

export function edgeStrength(lum: Float32Array, W: number, H: number): Float32Array {
  const out = new Float32Array(W * H);
  const at = (x: number, y: number) => lum[Math.min(H - 1, Math.max(0, y)) * W + Math.min(W - 1, Math.max(0, x))];
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const gx = at(x + 1, y - 1) + 2 * at(x + 1, y) + at(x + 1, y + 1) - at(x - 1, y - 1) - 2 * at(x - 1, y) - at(x - 1, y + 1);
      const gy = at(x - 1, y + 1) + 2 * at(x, y + 1) + at(x + 1, y + 1) - at(x - 1, y - 1) - 2 * at(x, y - 1) - at(x + 1, y - 1);
      out[y * W + x] = Math.hypot(gx, gy) / 4;
    }
  return out;
}

// ---------------------------------------------------------------- contours

const DX = [1, 0, -1, 0]; // E S W N (y down)
const DY = [0, 1, 0, -1];

/**
 * Closed boundary contours of the ink mask, as vertex loops on the pixel grid.
 * Outer outlines have positive signed area, holes negative.
 */
export function contours(mask: Uint8Array, W: number, H: number): Vec2[][] {
  const VW = W + 1;
  const nV = VW * (H + 1);
  // Up to two outgoing boundary edges per vertex (two only at diagonal saddles).
  const out1 = new Int8Array(nV).fill(-1);
  const out2 = new Int8Array(nV).fill(-1);
  const ink = (x: number, y: number) => x >= 0 && y >= 0 && x < W && y < H && mask[y * W + x] === 1;
  const addEdge = (x: number, y: number, d: number) => {
    const v = y * VW + x;
    if (out1[v] < 0) out1[v] = d;
    else out2[v] = d;
  };
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      if (mask[y * W + x] !== 1) continue;
      if (!ink(x, y - 1)) addEdge(x, y, 0); // top edge, heading east
      if (!ink(x + 1, y)) addEdge(x + 1, y, 1); // right edge, heading south
      if (!ink(x, y + 1)) addEdge(x + 1, y + 1, 2); // bottom edge, heading west
      if (!ink(x - 1, y)) addEdge(x, y + 1, 3); // left edge, heading north
    }
  const loops: Vec2[][] = [];
  const take = (v: number, prefer: number[]): number => {
    for (const d of prefer) {
      if (out1[v] === d) {
        out1[v] = out2[v];
        out2[v] = -1;
        return d;
      }
      if (out2[v] === d) {
        out2[v] = -1;
        return d;
      }
    }
    return -1;
  };
  for (let s = 0; s < nV; s++) {
    while (out1[s] >= 0) {
      const loop: Vec2[] = [];
      let v = s;
      let d = take(v, [out1[v]]);
      let guard = 0;
      while (d >= 0 && guard++ < 4 * nV) {
        const x = v % VW;
        const y = (v - x) / VW;
        loop.push({ x, y });
        v = (y + DY[d]) * VW + x + DX[d];
        if (v === s) break;
        // Prefer turning right (keeps diagonal-touching ink pixels separate), then straight, then left.
        d = take(v, [(d + 1) % 4, d, (d + 3) % 4]);
      }
      if (loop.length >= 4) loops.push(loop);
    }
  }
  return loops;
}

export function signedArea(pts: Vec2[]): number {
  let a = 0;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i];
    const q = pts[(i + 1) % pts.length];
    a += p.x * q.y - q.x * p.y;
  }
  return a / 2;
}

export function pointInPolygon(p: Vec2, poly: Vec2[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i];
    const b = poly[j];
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

// ---------------------------------------------------------------- smoothing & fitting

/** Laplacian smoothing on a closed loop. */
export function smoothLoop(pts: Vec2[], iterations: number): Vec2[] {
  let cur = pts;
  for (let it = 0; it < iterations; it++) {
    const n = cur.length;
    const next: Vec2[] = new Array(n);
    for (let i = 0; i < n; i++) {
      const a = cur[(i - 1 + n) % n];
      const b = cur[i];
      const c = cur[(i + 1) % n];
      next[i] = { x: (a.x + 2 * b.x + c.x) / 4, y: (a.y + 2 * b.y + c.y) / 4 };
    }
    cur = next;
  }
  return cur;
}

function cornerIndices(pts: Vec2[], angleDeg: number, k: number): number[] {
  const n = pts.length;
  if (n < 2 * k + 2) return [];
  const cosLimit = Math.cos((angleDeg * Math.PI) / 180);
  const score: number[] = new Array(n).fill(1);
  for (let i = 0; i < n; i++) {
    const a = pts[(i - k + n) % n];
    const b = pts[i];
    const c = pts[(i + k) % n];
    const ux = b.x - a.x;
    const uy = b.y - a.y;
    const vx = c.x - b.x;
    const vy = c.y - b.y;
    const lu = Math.hypot(ux, uy);
    const lv = Math.hypot(vx, vy);
    score[i] = lu && lv ? (ux * vx + uy * vy) / (lu * lv) : 1;
  }
  const out: number[] = [];
  for (let i = 0; i < n; i++) {
    if (score[i] > cosLimit) continue;
    // Local minimum of the turn cosine (sharpest point of the bend).
    let best = true;
    for (let j = 1; j <= k && best; j++) if (score[(i + j) % n] < score[i] || score[(i - j + n) % n] < score[i]) best = false;
    if (best && (!out.length || i - out[out.length - 1] > k)) out.push(i);
  }
  return out;
}

const handle = (from: Vec2, to: Vec2): Vec2 | null => {
  const h = { x: to.x - from.x, y: to.y - from.y };
  return Math.hypot(h.x, h.y) < 1e-3 ? null : h;
};

/** Fits a closed loop of points with cubic Beziers and returns closed-path anchors. */
export function fitLoop(pts: Vec2[], opts: Pick<TraceOptions, 'detail' | 'cornerAngle'>, place: Placement): Anchor[] {
  const n = pts.length;
  const k = Math.max(2, Math.min(6, Math.round(n / 40) + 2));
  let corners = cornerIndices(pts, opts.cornerAngle, k);
  const isCorner = new Set(corners);
  if (corners.length === 0) corners = [0, Math.floor(n / 2)];
  else if (corners.length === 1) corners = [corners[0], (corners[0] + Math.floor(n / 2)) % n];
  const maxError = 0.25 + (1 - Math.max(0, Math.min(1, opts.detail))) * 2.75;
  const cubics: { c: Cubic; corner: boolean }[] = [];
  for (let ci = 0; ci < corners.length; ci++) {
    const s = corners[ci];
    const e = corners[(ci + 1) % corners.length];
    const run: Vec2[] = [];
    for (let i = s; ; i = (i + 1) % n) {
      run.push(pts[i]);
      if (i === e) break;
    }
    if (run.length < 2) continue;
    const fit = run.length === 2 ? [[run[0], run[0], run[1], run[1]] as Cubic] : fitCurve(run, maxError);
    fit.forEach((c, j) => cubics.push({ c, corner: j === 0 && isCorner.has(s) }));
  }
  const m = cubics.length;
  if (m < 2) return [];
  const T = (p: Vec2) => ({ x: p.x * place.scale + place.offset.x, y: p.y * place.scale + place.offset.y });
  return cubics.map(({ c, corner }, i) => {
    const prev = cubics[(i - 1 + m) % m].c;
    const p = T(c[0]);
    const hout = handle(p, T(c[1]));
    const hin = handle(p, T(prev[2]));
    return { id: aid(), x: p.x, y: p.y, hin, hout, type: corner || !hin || !hout ? 'corner' : 'smooth' };
  });
}

// ---------------------------------------------------------------- full trace

const hex = (v: number) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0');

/** Colour over white for pixel i (RGBA index / 4). */
function rgbAt(data: Uint8ClampedArray, p: number): [number, number, number] {
  const i = p * 4;
  const a = data[i + 3] / 255;
  return [data[i] * a + 255 * (1 - a), data[i + 1] * a + 255 * (1 - a), data[i + 2] * a + 255 * (1 - a)];
}

/**
 * Palette by k-means (deterministic farthest-point seeding) and a label per
 * pixel, cleaned with a 3×3 majority filter so anti-aliased edges don't turn
 * into slivers. Returns one mask per colour, the background colour (most common
 * on the border) left out.
 */
export function colorMasks(img: TraceImage, k: number): { masks: Uint8Array[]; colors: string[] } {
  const { data, width: W, height: H } = img;
  const N = W * H;
  const K = Math.max(2, Math.min(24, Math.round(k)));
  const step = Math.max(1, Math.floor(N / 20000));
  const samples: [number, number, number][] = [];
  for (let p = 0; p < N; p += step) samples.push(rgbAt(data, p));
  const d2 = (a: number[], b: number[]) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2;
  // Seed with the most common colours (5-bit histogram) that are clearly different from each other.
  // Rare in-between colours (anti-aliased edges) are not seeds, so they don't become sliver shapes.
  const hist = new Map<number, { n: number; r: number; g: number; b: number }>();
  for (const [r, g, b] of samples) {
    const key = ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3);
    const h = hist.get(key);
    if (h) {
      h.n++;
      h.r += r;
      h.g += g;
      h.b += b;
    } else hist.set(key, { n: 1, r, g, b });
  }
  const bins = [...hist.values()].sort((a, b) => b.n - a.n);
  const centers: number[][] = [];
  const minShare = samples.length * 0.0006;
  for (const bin of bins) {
    if (centers.length >= K || bin.n < minShare) break;
    const c = [bin.r / bin.n, bin.g / bin.n, bin.b / bin.n];
    if (centers.every((x) => d2(x, c) > 40 * 40)) centers.push(c);
  }
  if (!centers.length) centers.push(samples[0].slice());
  const nearest = (c: number[]) => {
    let bi = 0;
    let bd = Infinity;
    for (let j = 0; j < centers.length; j++) {
      const d = d2(c, centers[j]);
      if (d < bd) {
        bd = d;
        bi = j;
      }
    }
    return bi;
  };
  for (let it = 0; it < 8; it++) {
    const sum = centers.map(() => [0, 0, 0, 0]);
    for (const sp of samples) {
      const j = nearest(sp);
      sum[j][0] += sp[0];
      sum[j][1] += sp[1];
      sum[j][2] += sp[2];
      sum[j][3]++;
    }
    sum.forEach((v, j) => v[3] && (centers[j] = [v[0] / v[3], v[1] / v[3], v[2] / v[3]]));
    // Drop colours that ended up with almost no pixels; their pixels join the nearest real colour.
    if (it === 4) {
      const keep = centers.filter((_, j) => sum[j][3] >= minShare);
      if (keep.length && keep.length < centers.length) centers.splice(0, centers.length, ...keep);
    }
  }
  let label = new Uint8Array(N);
  for (let p = 0; p < N; p++) label[p] = nearest(rgbAt(data, p));
  // Majority filter.
  const counts = new Uint16Array(centers.length);
  const cleaned = new Uint8Array(N);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      counts.fill(0);
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++) {
          const xx = Math.min(W - 1, Math.max(0, x + dx));
          const yy = Math.min(H - 1, Math.max(0, y + dy));
          counts[label[yy * W + xx]]++;
        }
      let best = label[y * W + x];
      for (let j = 0; j < counts.length; j++) if (counts[j] > counts[best]) best = j;
      cleaned[y * W + x] = counts[best] >= 5 ? best : label[y * W + x];
    }
  label = cleaned;
  const border = new Uint32Array(centers.length);
  for (let x = 0; x < W; x++) {
    border[label[x]]++;
    border[label[(H - 1) * W + x]]++;
  }
  for (let y = 0; y < H; y++) {
    border[label[y * W]]++;
    border[label[y * W + W - 1]]++;
  }
  let bg = 0;
  for (let j = 1; j < centers.length; j++) if (border[j] > border[bg]) bg = j;
  const masks: Uint8Array[] = [];
  const colors: string[] = [];
  for (let j = 0; j < centers.length; j++) {
    if (j === bg) continue;
    const m = new Uint8Array(N);
    let any = false;
    for (let p = 0; p < N; p++)
      if (label[p] === j) {
        m[p] = 1;
        any = true;
      }
    if (any) {
      masks.push(m);
      colors.push(`#${hex(centers[j][0])}${hex(centers[j][1])}${hex(centers[j][2])}`);
    }
  }
  return { masks, colors };
}

function bandMasks(img: TraceImage, o: TraceOptions): Uint8Array[] {
  const { width: W, height: H } = img;
  const lum = luminance(img);
  if (o.mode === 'edges') {
    const e = edgeStrength(lum, W, H);
    const m = new Uint8Array(W * H);
    for (let i = 0; i < m.length; i++) m[i] = (e[i] > o.threshold) !== o.invert ? 1 : 0;
    return [m];
  }
  const L = Math.max(1, Math.min(8, Math.round(o.levels)));
  const thresholds = L === 1 ? [o.threshold] : Array.from({ length: L }, (_, i) => (255 * (L - i)) / (L + 1));
  // Lightest band first: it covers the most area and sits at the bottom.
  return thresholds.map((t) => {
    const m = new Uint8Array(W * H);
    for (let i = 0; i < m.length; i++) m[i] = (o.invert ? lum[i] >= t : lum[i] < t) ? 1 : 0;
    return m;
  });
}

function averageColor(img: TraceImage, mask: Uint8Array, outer: Vec2[]): string {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const p of outer) {
    x0 = Math.min(x0, p.x);
    y0 = Math.min(y0, p.y);
    x1 = Math.max(x1, p.x);
    y1 = Math.max(y1, p.y);
  }
  const W = img.width;
  let r = 0;
  let g = 0;
  let b = 0;
  let n = 0;
  const step = Math.max(1, Math.floor(Math.sqrt(((x1 - x0) * (y1 - y0)) / 4000)));
  for (let y = Math.max(0, y0); y < Math.min(img.height, y1); y += step)
    for (let x = Math.max(0, x0); x < Math.min(W, x1); x += step) {
      const p = y * W + x;
      if (!mask[p]) continue;
      const i = p * 4;
      const a = img.data[i + 3] / 255;
      r += img.data[i] * a + 255 * (1 - a);
      g += img.data[i + 1] * a + 255 * (1 - a);
      b += img.data[i + 2] * a + 255 * (1 - a);
      n++;
    }
  return n ? `#${hex(r / n)}${hex(g / n)}${hex(b / n)}` : '#000000';
}

// ---------------------------------------------------------------- centerline (single line) tracing

const NX = [0, 1, 1, 1, 0, -1, -1, -1]; // N NE E SE S SW W NW (clockwise, y down)
const NY = [-1, -1, 0, 1, 1, 1, 0, -1];

/** Zhang–Suen thinning: reduces every ink stroke to a 1-pixel-wide skeleton. */
export function thin(mask: Uint8Array, W: number, H: number): Uint8Array {
  const m = mask.slice();
  for (let x = 0; x < W; x++) m[x] = m[(H - 1) * W + x] = 0;
  for (let y = 0; y < H; y++) m[y * W] = m[y * W + W - 1] = 0;
  const del: number[] = [];
  let changed = true;
  while (changed) {
    changed = false;
    for (let pass = 0; pass < 2; pass++) {
      del.length = 0;
      for (let y = 1; y < H - 1; y++)
        for (let x = 1; x < W - 1; x++) {
          const i = y * W + x;
          if (!m[i]) continue;
          const p = [m[i - W], m[i - W + 1], m[i + 1], m[i + W + 1], m[i + W], m[i + W - 1], m[i - 1], m[i - W - 1]];
          const b = p[0] + p[1] + p[2] + p[3] + p[4] + p[5] + p[6] + p[7];
          if (b < 2 || b > 6) continue;
          let a = 0;
          for (let k = 0; k < 8; k++) if (!p[k] && p[(k + 1) % 8]) a++;
          if (a !== 1) continue;
          const ok = pass === 0 ? !(p[0] && p[2] && p[4]) && !(p[2] && p[4] && p[6]) : !(p[0] && p[2] && p[6]) && !(p[0] && p[4] && p[6]);
          if (ok) del.push(i);
        }
      for (const i of del) m[i] = 0;
      if (del.length) changed = true;
    }
  }
  return m;
}

/** Chamfer distance (in px) from each ink pixel to the nearest background pixel. */
function inkDistance(mask: Uint8Array, W: number, H: number): Float32Array {
  const d = new Float32Array(W * H);
  const BIG = 1e9;
  for (let i = 0; i < d.length; i++) d[i] = mask[i] ? BIG : 0;
  const at = (x: number, y: number) => (x < 0 || y < 0 || x >= W || y >= H ? 0 : d[y * W + x]);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const i = y * W + x;
      if (!d[i]) continue;
      d[i] = Math.min(d[i], at(x - 1, y) + 1, at(x, y - 1) + 1, at(x - 1, y - 1) + 1.414, at(x + 1, y - 1) + 1.414);
    }
  for (let y = H - 1; y >= 0; y--)
    for (let x = W - 1; x >= 0; x--) {
      const i = y * W + x;
      if (!d[i]) continue;
      d[i] = Math.min(d[i], at(x + 1, y) + 1, at(x, y + 1) + 1, at(x + 1, y + 1) + 1.414, at(x - 1, y + 1) + 1.414);
    }
  return d;
}

/**
 * Skeleton → pixel paths. Nodes are end points and junctions (crossing number
 * ≠ 2); each path runs from a node to the next node. Loops with no node (an
 * "O") come out as closed paths.
 */
export function skeletonPaths(skel: Uint8Array, W: number, H: number): { pts: number[]; closed: boolean }[] {
  const on = (x: number, y: number) => x >= 0 && y >= 0 && x < W && y < H && skel[y * W + x] === 1;
  const crossing = new Uint8Array(W * H);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      if (!skel[y * W + x]) continue;
      let c = 0;
      for (let k = 0; k < 8; k++) if (!on(x + NX[k], y + NY[k]) && on(x + NX[(k + 1) % 8], y + NY[(k + 1) % 8])) c++;
      crossing[y * W + x] = c;
    }
  const isNode = (i: number) => crossing[i] !== 2;
  const visited = new Uint8Array(W * H);
  const seenPair = new Set<number>();
  const paths: { pts: number[]; closed: boolean }[] = [];
  const neighbours = (i: number) => {
    const x = i % W;
    const y = (i - x) / W;
    const out: number[] = [];
    // 4-neighbours first so the walk follows the line rather than cutting corners.
    for (const k of [0, 2, 4, 6, 1, 3, 5, 7]) if (on(x + NX[k], y + NY[k])) out.push((y + NY[k]) * W + x + NX[k]);
    return out;
  };
  const walk = (start: number, first: number, closedStart = false) => {
    const pts = [start, first];
    if (isNode(first) && !closedStart) {
      const key = Math.min(start, first) * W * H + Math.max(start, first);
      if (seenPair.has(key)) return;
      seenPair.add(key);
      paths.push({ pts, closed: false });
      return;
    }
    visited[first] = 1;
    let prev = start;
    let cur = first;
    for (;;) {
      // A node is a valid stop, except the start node right after leaving it (staircase pixels touch it diagonally).
      const cand = neighbours(cur).filter((q) => q !== prev && (isNode(q) ? !closedStart && (q !== start || pts.length > 4) : !visited[q]));
      // Back at the start of a loop.
      if (closedStart && neighbours(cur).includes(start) && pts.length > 3 && !cand.length) {
        paths.push({ pts, closed: true });
        return;
      }
      if (!cand.length) break;
      const node = cand.find(isNode);
      const next = node ?? cand[0];
      pts.push(next);
      if (node !== undefined) break;
      visited[next] = 1;
      prev = cur;
      cur = next;
    }
    paths.push({ pts, closed: false });
  };
  for (let i = 0; i < skel.length; i++) {
    if (!skel[i] || !isNode(i)) continue;
    visited[i] = 1;
    for (const q of neighbours(i)) if (isNode(q) || !visited[q]) walk(i, q);
  }
  for (let i = 0; i < skel.length; i++) {
    if (!skel[i] || visited[i] || isNode(i)) continue;
    visited[i] = 1;
    const n = neighbours(i).filter((q) => !visited[q]);
    if (n.length) walk(i, n[0], true);
  }
  return paths;
}

/** Joins paths that meet end to end at a pixel shared by exactly two of them. */
function mergePaths(paths: { pts: number[]; closed: boolean }[]): { pts: number[]; closed: boolean }[] {
  let list = paths.filter((p) => p.pts.length >= 2);
  for (let guard = 0; guard < 4; guard++) {
    const ends = new Map<number, number[]>();
    list.forEach((p, i) => {
      if (p.closed) return;
      for (const e of [p.pts[0], p.pts[p.pts.length - 1]]) ends.set(e, [...(ends.get(e) ?? []), i]);
    });
    const used = new Set<number>();
    const out: typeof list = [];
    let merged = false;
    list.forEach((p, i) => {
      if (used.has(i)) return;
      used.add(i);
      let pts = p.pts;
      if (!p.closed) {
        for (let side = 0; side < 2; side++) {
          for (;;) {
            const end = pts[pts.length - 1];
            const at = ends.get(end);
            if (!at || at.length !== 2) break;
            const j = at[0] === i ? at[1] : at[0];
            if (j === i || used.has(j)) break;
            used.add(j);
            const q = list[j].pts;
            pts = pts.concat((q[0] === end ? q : q.slice().reverse()).slice(1));
            merged = true;
          }
          pts = pts.slice().reverse();
        }
      }
      out.push({ pts, closed: p.closed || (pts.length > 3 && pts[0] === pts[pts.length - 1]) });
    });
    list = out;
    if (!merged) break;
  }
  return list;
}

/** Laplacian smoothing of an open polyline; the end points stay put. */
function smoothOpen(pts: Vec2[], iterations: number): Vec2[] {
  let cur = pts;
  for (let it = 0; it < iterations; it++) {
    const next = cur.slice();
    for (let i = 1; i < cur.length - 1; i++) next[i] = { x: (cur[i - 1].x + 2 * cur[i].x + cur[i + 1].x) / 4, y: (cur[i - 1].y + 2 * cur[i].y + cur[i + 1].y) / 4 };
    cur = next;
  }
  return cur;
}

/** Fits an open polyline with cubic Beziers and returns open-path anchors. */
export function fitOpen(pts: Vec2[], opts: Pick<TraceOptions, 'detail' | 'cornerAngle'>, place: Placement): Anchor[] {
  const n = pts.length;
  if (n < 2) return [];
  const k = Math.max(2, Math.min(6, Math.round(n / 40) + 2));
  const corners = cornerIndices(pts, opts.cornerAngle, k).filter((i) => i >= k && i < n - k);
  const cut = [0, ...corners, n - 1];
  const maxError = 0.25 + (1 - Math.max(0, Math.min(1, opts.detail))) * 2.75;
  const cubics: { c: Cubic; corner: boolean }[] = [];
  for (let ci = 0; ci < cut.length - 1; ci++) {
    const run = pts.slice(cut[ci], cut[ci + 1] + 1);
    if (run.length < 2) continue;
    const fit = run.length === 2 ? [[run[0], run[0], run[1], run[1]] as Cubic] : fitCurve(run, maxError);
    fit.forEach((c, j) => cubics.push({ c, corner: j === 0 && ci > 0 }));
  }
  if (!cubics.length) return [];
  const T = (p: Vec2) => ({ x: p.x * place.scale + place.offset.x, y: p.y * place.scale + place.offset.y });
  const anchors: Anchor[] = cubics.map(({ c, corner }, i) => {
    const p = T(c[0]);
    const hout = handle(p, T(c[1]));
    const hin = i > 0 ? handle(p, T(cubics[i - 1].c[2])) : null;
    return { id: aid(), x: p.x, y: p.y, hin, hout, type: corner || !hin || !hout ? 'corner' : 'smooth' };
  });
  const last = cubics[cubics.length - 1].c;
  const p = T(last[3]);
  anchors.push({ id: aid(), x: p.x, y: p.y, hin: handle(p, T(last[2])), hout: null, type: 'corner' });
  return anchors;
}

/** Line art as single strokes along the middle of each ink line. */
function traceCenterlines(img: TraceImage, o: TraceOptions, place: Placement, onProgress?: (f: number) => void): TracedShape[] {
  const { width: W, height: H } = img;
  const mask = bandMasks(img, { ...o, levels: 1 })[0];
  const dist = inkDistance(mask, W, H);
  onProgress?.(0.2);
  const skel = thin(mask, W, H);
  onProgress?.(0.6);
  const raw = skeletonPaths(skel, W, H);
  // Typical ink thickness, so tiny side branches from thinning can be dropped.
  let sum = 0;
  let cnt = 0;
  for (let i = 0; i < skel.length; i++)
    if (skel[i]) {
      sum += dist[i];
      cnt++;
    }
  const halfW = cnt ? sum / cnt : 1;
  // A tip is the loose end of a line: one skeleton neighbour, or two that touch each other.
  const isTip = (i: number) => {
    const x = i % W;
    const y = (i - x) / W;
    const n: Vec2[] = [];
    for (let k = 0; k < 8; k++) {
      const xx = x + NX[k];
      const yy = y + NY[k];
      if (xx >= 0 && yy >= 0 && xx < W && yy < H && skel[yy * W + xx]) n.push({ x: xx, y: yy });
    }
    return n.length <= 1 || (n.length === 2 && Math.abs(n[0].x - n[1].x) <= 1 && Math.abs(n[0].y - n[1].y) <= 1);
  };
  const spur = Math.max(3, halfW * 2.5);
  const kept = raw.filter((p) => {
    if (p.closed) return p.pts.length * halfW * 2 >= o.noise;
    const freeEnds = [p.pts[0], p.pts[p.pts.length - 1]].filter(isTip).length;
    if (freeEnds === 2) return p.pts.length * halfW * 2 >= Math.max(o.noise, 4);
    if (freeEnds === 1) return p.pts.length >= spur;
    // Junction to junction: drop the 1–2 pixel links inside a crossing blob.
    return p.pts.length >= 3;
  });
  const paths = mergePaths(kept);
  const iterations = Math.round(Math.max(0, Math.min(1, o.smoothing)) * 6) + 1;
  const out: TracedShape[] = [];
  paths.forEach((p, idx) => {
    let pts = p.pts.map((i) => ({ x: (i % W) + 0.5, y: Math.floor(i / W) + 0.5 }));
    let closed = p.closed;
    if (closed && pts.length > 1 && pts[0].x === pts[pts.length - 1].x && pts[0].y === pts[pts.length - 1].y) pts.pop();
    if (closed && pts.length < 8) closed = false;
    const anchors = closed ? fitLoop(smoothLoop(pts, iterations), o, place) : fitOpen((pts = smoothOpen(pts, iterations)), o, place);
    if (anchors.length < 2) return;
    let wsum = 0;
    for (const i of p.pts) wsum += dist[i];
    const width = Math.max(0.5, ((2 * wsum) / p.pts.length - 1) * place.scale);
    const box = p.pts.map((i) => ({ x: i % W, y: Math.floor(i / W) }));
    out.push({ outer: anchors, holes: [], color: averageColor(img, mask, [...box, ...box.map((b) => ({ x: b.x + 1, y: b.y + 1 }))]), level: 0, line: { width, closed } });
    if (onProgress && idx % 40 === 0) onProgress(0.6 + (0.4 * idx) / paths.length);
  });
  onProgress?.(1);
  return out;
}

export function trace(img: TraceImage, o: TraceOptions, place: Placement = { scale: 1, offset: { x: 0, y: 0 } }, onProgress?: (f: number) => void): TracedShape[] {
  if (o.mode !== 'colors' && o.centerline) return traceCenterlines(img, o, place, onProgress);
  // Colours mode uses the palette colour of each region (exact, unaffected by anti-aliased edges).
  const palette = o.mode === 'colors' ? colorMasks(img, o.colors) : null;
  const masks = palette ? palette.masks : bandMasks(img, o);
  const found: { shape: TracedShape; area: number }[] = [];
  const iterations = Math.round(Math.max(0, Math.min(1, o.smoothing)) * 6);
  masks.forEach((mask, level) => {
    const loops = contours(mask, img.width, img.height).filter((l) => Math.abs(signedArea(l)) >= Math.max(1, o.noise));
    const outers = loops.filter((l) => signedArea(l) > 0).map((l) => ({ pts: l, area: signedArea(l), holes: [] as Vec2[][] }));
    outers.sort((a, b) => a.area - b.area);
    for (const h of loops.filter((l) => signedArea(l) < 0)) {
      const probe = h[0];
      // Probe just inside the hole's first edge to avoid sitting exactly on shared vertices.
      const owner = outers.find((ou) => ou.area > -signedArea(h) && pointInPolygon({ x: probe.x + 0.5, y: probe.y - 0.5 }, ou.pts)) ?? outers.find((ou) => ou.area > -signedArea(h) && pointInPolygon(probe, ou.pts));
      owner?.holes.push(h);
    }
    // Largest first, so smaller shapes stack above the ones that contain them.
    outers.reverse().forEach((ou, i) => {
      const outer = fitLoop(smoothLoop(ou.pts, iterations), o, place);
      if (outer.length < 2) return;
      const holes = ou.holes.map((h) => fitLoop(smoothLoop(h, iterations), o, place)).filter((h) => h.length >= 2);
      found.push({ shape: { outer, holes, color: palette ? palette.colors[level] : averageColor(img, mask, ou.pts), level }, area: ou.area });
      if (onProgress && i % 20 === 0) onProgress((level + i / Math.max(1, outers.length)) / masks.length);
    });
  });
  // Colour regions from different palette entries interleave: stack them all by size.
  if (o.mode === 'colors') found.sort((a, b) => b.area - a.area);
  onProgress?.(1);
  return found.map((f) => f.shape);
}
