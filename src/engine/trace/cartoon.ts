/**
 * "Cartoon" tracing for clean pictures with dark outlines (colouring-book style).
 *
 * Instead of tracing every colour edge as a filled blob, it splits the picture
 * the way a person would draw it:
 *
 * 1. Lines: the dark outline strokes are thinned to their centre line
 *    (Zhang-Suen), followed into chains, tiny spurs are cut, and chains that
 *    continue each other through a junction are joined into long strokes.
 *    Each stroke keeps the measured ink width, so it is drawn with one smooth
 *    pen movement instead of as two outlines of a black shape.
 * 2. Solid black areas (pupils, a black nose) are too thick to be a line; they
 *    become filled colour shapes.
 * 3. Colours: the areas between the lines get a palette colour (k-means),
 *    tiny specks are merged into their neighbour, and every area is grown to
 *    the middle of the lines around it, so there are no white gaps under the
 *    lines. Holes are filled because the smaller shapes inside are stacked on top.
 *
 * Pure functions, no DOM: runs in the trace worker and in unit tests.
 */
import type { Anchor, Vec2 } from '@/types/document';
import type { Cubic } from '../bezier/cubic';
import { fitCurve } from '../bezier/fit';
import { contours, fitLoop, pointInPolygon, signedArea, type Placement, type TracedShape, type TraceImage, type TraceOptions } from './trace';

export interface TracedLine {
  anchors: Anchor[];
  closed: boolean;
  /** Stroke width in document units. */
  width: number;
  color: string;
}

export interface CartoonResult {
  lines: TracedLine[];
  /** Fill shapes, bottom → top (largest first). */
  fills: TracedShape[];
  /** Lines are drawn best as thick as in the picture: thin face lines next to thick hair strands. */
  mixedWidths?: boolean;
}

let nextId = 0;
const aid = () => `a${Date.now().toString(36)}c${(nextId++).toString(36)}`;
const hex = (v: number) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0');
const toHex = (c: number[]) => `#${hex(c[0])}${hex(c[1])}${hex(c[2])}`;

// 8-neighbourhood in clockwise order starting north: P2..P9 of Zhang-Suen.
const NX = [0, 1, 1, 1, 0, -1, -1, -1];
const NY = [-1, -1, 0, 1, 1, 1, 0, -1];

/** Colour over white for pixel p. */
function rgb(data: Uint8ClampedArray, p: number): [number, number, number] {
  const i = p * 4;
  const a = data[i + 3] / 255;
  return [data[i] * a + 255 * (1 - a), data[i + 1] * a + 255 * (1 - a), data[i + 2] * a + 255 * (1 - a)];
}

// ---------------------------------------------------------------- masks

/** Dark pixels: the brightest channel is below the threshold, so dark reds and blues are not ink. */
export function inkMask(img: TraceImage, threshold: number): Uint8Array {
  const N = img.width * img.height;
  const m = new Uint8Array(N);
  for (let p = 0; p < N; p++) {
    const [r, g, b] = rgb(img.data, p);
    m[p] = Math.max(r, g, b) < threshold ? 1 : 0;
  }
  return m;
}

/**
 * Ink for cartoon pictures. Pixels darker than the threshold are ink for sure.
 * Thin lines are often lighter than that (anti-aliasing mixes them with the
 * paper, more so in small or soft pictures), so a lighter pixel is ink too
 * when it is a dark ridge (clearly darker than the picture on BOTH sides, as
 * across a line, not just at the edge of a darker colour area) and it joins
 * up with sure ink. Then a faint line is followed to its end instead of
 * breaking into pieces, while dark colour areas (a brown door) stay colour.
 * `keepStripes`: narrow stripes of a strong colour are never taken for faint lines.
 */
export function cartoonInk(img: TraceImage, threshold: number, keepStripes = false): Uint8Array {
  const { width: W, height: H } = img;
  const N = W * H;
  const v = new Float32Array(N);
  for (let p = 0; p < N; p++) {
    const [r, g, b] = rgb(img.data, p);
    v[p] = Math.max(r, g, b);
  }
  const m = new Uint8Array(N);
  const weak = Math.min(235, threshold + 90);
  const queue: number[] = [];
  for (let p = 0; p < N; p++)
    if (v[p] < threshold) {
      m[p] = 1;
      queue.push(p);
    }
  // A ridge: brighter by `rise` at distance 2 or 3 on both sides, in one of 4 directions.
  const rise = 28;
  const dirs = [1, 0, 0, 1, 1, 1, 1, -1];
  const ridge = (p: number) => {
    const x = p % W;
    const y = (p - x) / W;
    for (let k = 0; k < 8; k += 2)
      for (const s of [2, 3]) {
        const dx = dirs[k] * s;
        const dy = dirs[k + 1] * s;
        if (x - dx < 0 || x + dx >= W || Math.min(y - dy, y + dy) < 0 || Math.max(y - dy, y + dy) >= H) continue;
        if (v[p - dy * W - dx] - v[p] > rise && v[p + dy * W + dx] - v[p] > rise) return true;
      }
    return false;
  };
  // A narrow stripe of a real colour (navy on a white shirt) is a dark ridge too,
  // but it is not a faint line: its strong colour covers a real part of the picture.
  const key = (p: number) => {
    const [r, g, b] = rgb(img.data, p);
    return Math.max(r, g, b) - Math.min(r, g, b) < 60 ? -1 : ((r >> 5) << 6) | ((g >> 5) << 3) | (b >> 5);
  };
  const colourCount = new Map<number, number>();
  if (keepStripes)
    for (let p = 0; p < N; p++)
      if (!m[p] && v[p] < weak) {
        const k = key(p);
        if (k >= 0) colourCount.set(k, (colourCount.get(k) ?? 0) + 1);
      }
  const isColour = (p: number) => (colourCount.get(key(p)) ?? 0) > N * 0.01;
  const tried = new Uint8Array(N);
  for (let i = 0; i < queue.length; i++) {
    const p = queue[i];
    const x = p % W;
    const y = (p - x) / W;
    for (let k = 0; k < 8; k++) {
      const xx = x + NX[k];
      const yy = y + NY[k];
      if (xx < 0 || yy < 0 || xx >= W || yy >= H) continue;
      const q = yy * W + xx;
      if (m[q] || tried[q] || v[q] >= weak) continue;
      tried[q] = 1;
      if (!ridge(q) || (keepStripes && isColour(q))) continue;
      m[q] = 1;
      queue.push(q);
    }
  }
  return m;
}

/**
 * Dark colour areas that are not the lines: dark grey hair with black strands
 * drawn over it. All of it is darker than the ink threshold, so the hair and its
 * lines became one flat black shape. When the dark flat pixels have two clearly
 * separate brightness levels (black lines, and a somewhat lighter dark colour
 * that covers a real area), the lighter level is a colour to fill, not ink.
 * Returns a mask of those areas, or null when the picture has only one dark level.
 */
export function darkAreas(img: TraceImage, ink: Uint8Array, threshold: number): Uint8Array | null {
  const { width: W, height: H } = img;
  const N = W * H;
  const v = new Uint8Array(N);
  for (let p = 0; p < N; p++) v[p] = Math.round(Math.max(...rgb(img.data, p)));
  // Brightness of the flat dark pixels (soft line edges would blur the two levels together).
  const hist = new Float32Array(256);
  let total = 0;
  for (let y = 1; y < H - 1; y++)
    for (let x = 1; x < W - 1; x++) {
      const p = y * W + x;
      if (!ink[p] || v[p] >= threshold) continue;
      if ([p - 1, p + 1, p - W, p + W].some((q) => Math.abs(v[q] - v[p]) > 5)) continue;
      hist[v[p]]++;
      total++;
    }
  if (!total) return null;
  const level = Float32Array.from(hist, (_, i) => {
    let n = 0;
    for (let k = Math.max(0, i - 2); k <= Math.min(255, i + 2); k++) n += hist[k];
    return n;
  });
  const peak = (from: number, to: number) => {
    let best = from;
    for (let i = from; i <= to; i++) if (level[i] > level[best]) best = i;
    return best;
  };
  // The best pair: a dark level, a lighter one at least 16 steps up, and a deep dip between them.
  const limit = Math.min(255, Math.ceil(threshold));
  let split = -1;
  let top = -1;
  for (let cut = 6; cut < limit - 6; cut++) {
    const lo = peak(0, cut);
    const hi = peak(cut + 1, limit);
    if (hi - lo < 16 || level[lo] < total * 0.02 || level[hi] < total * 0.1) continue;
    if (level[cut] > 0.2 * Math.min(level[lo], level[hi])) continue;
    if (split < 0 || level[cut] < level[split]) [split, top] = [cut, hi];
  }
  if (split < 0) return null;
  // Halfway is the fairest edge between a line and the colour beside it.
  const from = Math.max(split, Math.round((peak(0, split) + top) / 2));
  const area = new Uint8Array(N);
  for (let p = 0; p < N; p++) if (ink[p] && v[p] >= from && v[p] <= top + 14) area[p] = 1;
  // Soft edges of black lines on light paper pass through the same brightness:
  // only places at least a few pixels wide count, grown back out to their edge.
  const d = distanceInside(area, W, H);
  const wide = Math.max(2.5, Math.max(W, H) / 400);
  const out = new Uint8Array(N);
  const reach = new Float32Array(N);
  const q: number[] = [];
  for (let p = 0; p < N; p++) if (d[p] >= wide) {
    out[p] = 1;
    reach[p] = 2 * d[p] + 2;
    q.push(p);
  }
  for (let i = 0; i < q.length; i++) {
    const p = q[i];
    const x = p % W;
    const left = reach[p] - 1;
    if (left <= 0) continue;
    for (const r of [x > 0 ? p - 1 : -1, x < W - 1 ? p + 1 : -1, p - W, p + W]) {
      if (r < 0 || r >= N || !area[r] || reach[r] >= left) continue;
      reach[r] = left;
      out[r] = 1;
      q.push(r);
    }
  }
  const cc = components(out, W, H, false, (x) => x === 1);
  // Black lines must go around or through it, as on hair or a penguin. A dark
  // colour that simply ends at paper (a dark frame or background) is left as it was.
  const edge = new Float64Array(cc.sizes.length);
  const lined = new Float64Array(cc.sizes.length);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const p = y * W + x;
      if (!out[p]) continue;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        if (x + dx < 0 || y + dy < 0 || x + dx >= W || y + dy >= H || out[p + dy * W + dx]) continue;
        edge[cc.label[p]]++;
        // Two pixels on, past the soft edge.
        const xx = Math.max(0, Math.min(W - 1, x + 2 * dx));
        const yy = Math.max(0, Math.min(H - 1, y + 2 * dy));
        if (v[yy * W + xx] < from) lined[cc.label[p]]++;
      }
    }
  for (let p = 0; p < N; p++) if (out[p] && lined[cc.label[p]] < 0.5 * edge[cc.label[p]]) out[p] = 0;
  for (let c = 0; c < edge.length; c++) if (lined[c] < 0.5 * edge[c]) cc.sizes[c] = 0;
  // It must be a real part of the picture, not a few dark spots.
  const large = N * 0.004;
  if (!cc.sizes.some((n) => n >= large)) return null;
  // Smaller pieces count only right next to a large one (the hair between two
  // strands). An eyebrow or a pupil on its own stays solid black, as before.
  const notLarge = new Uint8Array(N);
  for (let p = 0; p < N; p++) notLarge[p] = out[p] && cc.sizes[cc.label[p]] >= large ? 0 : 1;
  const away = distanceInside(notLarge, W, H);
  const beside = new Uint8Array(cc.sizes.length);
  for (let p = 0; p < N; p++) if (out[p] && away[p] <= Math.max(W, H) / 100) beside[cc.label[p]] = 1;
  for (let p = 0; p < N; p++) if (out[p] && (!beside[cc.label[p]] || cc.sizes[cc.label[p]] < 30)) out[p] = 0;
  return out;
}

/** Connected components (4- or 8-connected) of pixels where value[p] === v. Returns labels (-1 = other) and sizes. */
export function components(value: ArrayLike<number>, W: number, H: number, eight: boolean, include: (v: number) => boolean): { label: Int32Array; sizes: number[]; values: number[] } {
  const N = W * H;
  const label = new Int32Array(N).fill(-1);
  const sizes: number[] = [];
  const values: number[] = [];
  const stack = new Int32Array(N);
  for (let s = 0; s < N; s++) {
    if (label[s] >= 0 || !include(value[s])) continue;
    const id = sizes.length;
    const v = value[s];
    let top = 0;
    stack[top++] = s;
    label[s] = id;
    let n = 0;
    while (top) {
      const p = stack[--top];
      n++;
      const x = p % W;
      const y = (p - x) / W;
      for (let k = 0; k < 8; k++) {
        if (!eight && k % 2 === 1) continue;
        const xx = x + NX[k];
        const yy = y + NY[k];
        if (xx < 0 || yy < 0 || xx >= W || yy >= H) continue;
        const q = yy * W + xx;
        if (label[q] < 0 && value[q] === v) {
          label[q] = id;
          stack[top++] = q;
        }
      }
    }
    sizes.push(n);
    values.push(v);
  }
  return { label, sizes, values };
}

/** Chamfer distance (1, √2) from every mask pixel to the nearest non-mask pixel. */
export function distanceInside(mask: Uint8Array, W: number, H: number): Float32Array {
  const D = 1;
  const D2 = Math.SQRT2;
  const d = new Float32Array(W * H);
  for (let p = 0; p < d.length; p++) d[p] = mask[p] ? 1e9 : 0;
  const at = (x: number, y: number) => (x < 0 || y < 0 || x >= W || y >= H ? 0 : d[y * W + x]);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const p = y * W + x;
      if (!d[p]) continue;
      d[p] = Math.min(d[p], at(x - 1, y) + D, at(x, y - 1) + D, at(x - 1, y - 1) + D2, at(x + 1, y - 1) + D2);
    }
  for (let y = H - 1; y >= 0; y--)
    for (let x = W - 1; x >= 0; x--) {
      const p = y * W + x;
      if (!d[p]) continue;
      d[p] = Math.min(d[p], at(x + 1, y) + D, at(x, y + 1) + D, at(x + 1, y + 1) + D2, at(x - 1, y + 1) + D2);
    }
  return d;
}

// ---------------------------------------------------------------- thinning

/** Zhang-Suen thinning to a one-pixel skeleton, then staircase corners removed. */
export function skeletonize(mask: Uint8Array, W: number, H: number): Uint8Array {
  const s = mask.slice();
  const get = (x: number, y: number) => (x < 0 || y < 0 || x >= W || y >= H ? 0 : s[y * W + x]);
  let list: number[] = [];
  for (let p = 0; p < s.length; p++) if (s[p]) list.push(p);
  const nb = new Array<number>(8);
  let changed = true;
  while (changed) {
    changed = false;
    for (let step = 0; step < 2; step++) {
      const del: number[] = [];
      for (const p of list) {
        if (!s[p]) continue;
        const x = p % W;
        const y = (p - x) / W;
        let B = 0;
        for (let k = 0; k < 8; k++) B += nb[k] = get(x + NX[k], y + NY[k]);
        if (B < 2 || B > 6) continue;
        let A = 0;
        for (let k = 0; k < 8; k++) if (!nb[k] && nb[(k + 1) % 8]) A++;
        if (A !== 1) continue;
        // nb: 0=N(P2) 1=NE 2=E(P4) 3=SE 4=S(P6) 5=SW 6=W(P8) 7=NW
        if (step === 0 ? nb[0] * nb[2] * nb[4] || nb[2] * nb[4] * nb[6] : nb[0] * nb[2] * nb[6] || nb[0] * nb[4] * nb[6]) continue;
        del.push(p);
      }
      if (del.length) changed = true;
      for (const p of del) s[p] = 0;
    }
    list = list.filter((p) => s[p]);
  }
  // Remove staircase pixels: a pixel with two 4-neighbours at a right angle
  // (N and E, ...) whose neighbours stay connected without it. Zhang-Suen leaves
  // such double steps on diagonal lines; there every pixel looks like a junction,
  // the whole line becomes one junction node and short diagonal lines (sun rays)
  // were lost. One pass in place, so only one pixel of each pair goes.
  const ringAdj = (i: number, j: number) => {
    const d = (j - i + 8) % 8;
    return d === 1 || d === 7 || (i % 2 === 0 && j % 2 === 0 && (d === 2 || d === 6));
  };
  for (const p of list) {
    const x = p % W;
    const y = (p - x) / W;
    let B = 0;
    for (let k = 0; k < 8; k++) B += nb[k] = get(x + NX[k], y + NY[k]);
    // Only plain line pixels (2 or 3 neighbours, two of them sides at a right
    // angle): pixels at real crossings are left alone, so crossings stay one node.
    if (B < 2 || B > 3) continue;
    const sides = nb[0] + nb[2] + nb[4] + nb[6];
    const corner = (nb[0] && nb[2]) || (nb[2] && nb[4]) || (nb[4] && nb[6]) || (nb[6] && nb[0]);
    if (!corner || sides !== 2) continue;
    // Neighbours must form one 8-connected group without p.
    const on: number[] = [];
    for (let k = 0; k < 8; k++) if (nb[k]) on.push(k);
    const seen = new Set<number>([on[0]]);
    const stack = [on[0]];
    while (stack.length) {
      const i = stack.pop()!;
      for (const j of on) if (!seen.has(j) && ringAdj(i, j)) {
        seen.add(j);
        stack.push(j);
      }
    }
    if (seen.size === on.length) s[p] = 0;
  }
  return s;
}

// ---------------------------------------------------------------- skeleton graph

interface Chain {
  pts: number[];
  /** Node ids at both ends (-1 = free end, for closed loops both -2). */
  a: number;
  b: number;
}

/** Follows a skeleton into chains between end points and junctions. Junction pixels next to each other form one node. */
export function skeletonChains(skel: Uint8Array, W: number, H: number): { chains: Chain[]; nodeCount: number } {
  const N = W * H;
  const on = (x: number, y: number) => x >= 0 && y >= 0 && x < W && y < H && skel[y * W + x] === 1;
  const deg = new Uint8Array(N);
  for (let p = 0; p < N; p++) {
    if (!skel[p]) continue;
    const x = p % W;
    const y = (p - x) / W;
    let n = 0;
    for (let k = 0; k < 8; k++) if (on(x + NX[k], y + NY[k])) n++;
    deg[p] = n;
  }
  // Node ids: each end point is its own node; touching junction pixels share one.
  const node = new Int32Array(N).fill(-1);
  let nodeCount = 0;
  for (let p = 0; p < N; p++) {
    if (!skel[p] || deg[p] === 2 || node[p] >= 0) continue;
    const id = nodeCount++;
    node[p] = id;
    if (deg[p] < 3) continue;
    const stack = [p];
    while (stack.length) {
      const q = stack.pop()!;
      const x = q % W;
      const y = (q - x) / W;
      for (let k = 0; k < 8; k++) {
        const xx = x + NX[k];
        const yy = y + NY[k];
        if (!on(xx, yy)) continue;
        const r = yy * W + xx;
        if (deg[r] >= 3 && node[r] < 0) {
          node[r] = id;
          stack.push(r);
        }
      }
    }
  }
  const visited = new Uint8Array(N);
  const chains: Chain[] = [];
  const nbrs = (p: number) => {
    const x = p % W;
    const y = (p - x) / W;
    const out: number[] = [];
    // 4-neighbours first so walks prefer straight steps.
    for (const k of [0, 2, 4, 6, 1, 3, 5, 7]) if (on(x + NX[k], y + NY[k])) out.push((y + NY[k]) * W + x + NX[k]);
    return out;
  };
  const walk = (start: number, first: number): number[] => {
    const pts = [start, first];
    let prev = start;
    let cur = first;
    while (node[cur] < 0) {
      visited[cur] = 1;
      let next = -1;
      for (const q of nbrs(cur)) {
        if (q === prev || (node[q] < 0 && visited[q])) continue;
        // Don't step back into the start node through a different pixel right away.
        if (node[q] >= 0 && node[q] === node[start] && pts.length < 3) continue;
        next = q;
        break;
      }
      if (next < 0) break;
      prev = cur;
      cur = next;
      pts.push(cur);
    }
    return pts;
  };
  const seen = new Set<string>();
  for (let p = 0; p < N; p++) {
    if (node[p] < 0) continue;
    for (const q of nbrs(p)) {
      if (node[q] >= 0) {
        // Directly touching nodes (an end point next to a junction): a 2-pixel chain.
        if (node[q] === node[p]) continue;
        const key = node[p] < node[q] ? `${p}:${q}` : `${q}:${p}`;
        if (seen.has(key)) continue;
        seen.add(key);
        chains.push({ pts: [p, q], a: node[p], b: node[q] });
        continue;
      }
      if (visited[q]) continue;
      const pts = walk(p, q);
      const end = pts[pts.length - 1];
      chains.push({ pts, a: node[p], b: node[end] >= 0 ? node[end] : -1 });
    }
  }
  // Closed loops without any node.
  for (let p = 0; p < N; p++) {
    if (!skel[p] || visited[p] || node[p] >= 0) continue;
    const pts = [p];
    visited[p] = 1;
    let cur = p;
    for (;;) {
      const next = nbrs(cur).find((q) => !visited[q] && node[q] < 0);
      if (next === undefined) break;
      visited[next] = 1;
      pts.push(next);
      cur = next;
    }
    if (pts.length > 2) chains.push({ pts, a: -2, b: -2 });
  }
  return { chains, nodeCount };
}

/** Unit direction leaving a chain end, measured `reach` pixels into the chain. */
function endDir(pts: number[], atStart: boolean, W: number, reach: number): Vec2 {
  const n = pts.length;
  const i0 = atStart ? 0 : n - 1;
  const i1 = atStart ? Math.min(n - 1, reach) : Math.max(0, n - 1 - reach);
  const x0 = pts[i0] % W;
  const y0 = (pts[i0] - x0) / W;
  const x1 = pts[i1] % W;
  const y1 = (pts[i1] - x1) / W;
  const l = Math.hypot(x0 - x1, y0 - y1) || 1;
  // Pointing out of the chain, through the end.
  return { x: (x0 - x1) / l, y: (y0 - y1) / l };
}

/**
 * Cuts short spurs and joins chains that continue each other through a junction.
 * Returns pixel paths (open, or closed when a path comes back to itself).
 */
export function joinChains(input: Chain[], W: number, spur: number, minLength: number): { pts: number[]; closed: boolean }[] {
  let chains = input.filter((c) => c.pts.length >= 2);
  // Repeatedly remove short branches that end in a free end and hang off a junction.
  for (let pass = 0; pass < 3; pass++) {
    const count = new Map<number, number>();
    for (const c of chains) for (const n of [c.a, c.b]) if (n >= 0) count.set(n, (count.get(n) ?? 0) + 1);
    const isFree = (n: number) => n === -1 || (n >= 0 && (count.get(n) ?? 0) <= 1);
    const before = chains.length;
    chains = chains.filter((c) => {
      if (c.a === -2) return c.pts.length >= minLength;
      const freeA = isFree(c.a);
      const freeB = isFree(c.b);
      if (freeA && freeB) return c.pts.length >= minLength;
      if ((freeA || freeB) && c.pts.length < spur) return false;
      return true;
    });
    if (chains.length === before) break;
  }
  // Ends meeting at each node.
  const ends = new Map<number, { c: number; start: boolean }[]>();
  chains.forEach((c, i) => {
    if (c.a >= 0) (ends.get(c.a) ?? ends.set(c.a, []).get(c.a)!).push({ c: i, start: true });
    if (c.b >= 0) (ends.get(c.b) ?? ends.set(c.b, []).get(c.b)!).push({ c: i, start: false });
  });
  // link[2*i + (start?0:1)] = partner end code.
  const link = new Int32Array(chains.length * 2).fill(-1);
  const code = (e: { c: number; start: boolean }) => e.c * 2 + (e.start ? 0 : 1);
  const reach = Math.max(4, Math.round(spur));
  for (const list of ends.values()) {
    if (list.length < 2) continue;
    const dirs = list.map((e) => endDir(chains[e.c].pts, e.start, W, reach));
    const pairs: { i: number; j: number; s: number }[] = [];
    for (let i = 0; i < list.length; i++)
      for (let j = i + 1; j < list.length; j++) {
        if (list[i].c === list[j].c && chains[list[i].c].pts.length < 3 * reach) continue;
        // Straight continuation: the two "out" directions point opposite ways (dot = -1).
        pairs.push({ i, j, s: dirs[i].x * dirs[j].x + dirs[i].y * dirs[j].y });
      }
    pairs.sort((p, q) => p.s - q.s);
    const used = new Set<number>();
    for (const pr of pairs) {
      if (used.has(pr.i) || used.has(pr.j)) continue;
      // Two ends only: always continue (a corner). More: only fairly straight continuations.
      if (list.length > 2 && pr.s > -0.35) continue;
      used.add(pr.i);
      used.add(pr.j);
      link[code(list[pr.i])] = code(list[pr.j]);
      link[code(list[pr.j])] = code(list[pr.i]);
    }
  }
  const done = new Uint8Array(chains.length);
  const out: { pts: number[]; closed: boolean }[] = [];
  const follow = (startCode: number) => {
    // Start at the end `startCode` and walk through linked chains.
    const pts: number[] = [];
    let cur = startCode;
    let closed = false;
    for (;;) {
      const ci = cur >> 1;
      if (done[ci]) {
        closed = true;
        break;
      }
      done[ci] = 1;
      const c = chains[ci].pts;
      const seq = cur % 2 === 0 ? c : c.slice().reverse();
      for (let k = pts.length && pts[pts.length - 1] === seq[0] ? 1 : 0; k < seq.length; k++) pts.push(seq[k]);
      const other = cur ^ 1;
      const nxt = link[other];
      if (nxt < 0) break;
      if (done[nxt >> 1]) {
        closed = nxt === startCode;
        break;
      }
      cur = nxt;
    }
    return { pts, closed };
  };
  // Plain loops, then open paths (from free ends), then whatever is left are linked loops.
  chains.forEach((c, i) => {
    if (c.a !== -2) return;
    done[i] = 1;
    out.push({ pts: c.pts, closed: true });
  });
  for (let i = 0; i < chains.length; i++) {
    if (done[i]) continue;
    if (link[i * 2] < 0) out.push(follow(i * 2));
    else if (link[i * 2 + 1] < 0) out.push(follow(i * 2 + 1));
  }
  for (let i = 0; i < chains.length; i++) {
    if (done[i]) continue;
    const r = follow(i * 2);
    out.push({ pts: r.pts, closed: true });
  }
  return out.filter((p) => p.pts.length >= minLength);
}

// ---------------------------------------------------------------- open curve fitting

function smoothOpen(pts: Vec2[], iterations: number): Vec2[] {
  let cur = pts;
  for (let it = 0; it < iterations; it++) {
    const n = cur.length;
    if (n < 3) return cur;
    const next = cur.slice();
    for (let i = 1; i < n - 1; i++) next[i] = { x: (cur[i - 1].x + 2 * cur[i].x + cur[i + 1].x) / 4, y: (cur[i - 1].y + 2 * cur[i].y + cur[i + 1].y) / 4 };
    cur = next;
  }
  return cur;
}

function openCorners(pts: Vec2[], angleDeg: number, k: number): number[] {
  const n = pts.length;
  const cosLimit = Math.cos((angleDeg * Math.PI) / 180);
  const score = new Array<number>(n).fill(1);
  for (let i = k; i < n - k; i++) {
    const a = pts[i - k];
    const b = pts[i];
    const c = pts[i + k];
    const ux = b.x - a.x;
    const uy = b.y - a.y;
    const vx = c.x - b.x;
    const vy = c.y - b.y;
    const lu = Math.hypot(ux, uy);
    const lv = Math.hypot(vx, vy);
    score[i] = lu && lv ? (ux * vx + uy * vy) / (lu * lv) : 1;
  }
  const out: number[] = [];
  for (let i = k; i < n - k; i++) {
    if (score[i] > cosLimit) continue;
    let best = true;
    for (let j = 1; j <= k && best; j++) if (score[i + j] < score[i] || score[i - j] < score[i]) best = false;
    if (best && (!out.length || i - out[out.length - 1] > k)) out.push(i);
  }
  return out;
}

/** Fits an open polyline with cubic Beziers (corners kept sharp) and returns open-path anchors. */
export function fitOpen(pts: Vec2[], opts: Pick<TraceOptions, 'detail' | 'cornerAngle'>, place: Placement): Anchor[] {
  const n = pts.length;
  if (n < 2) return [];
  const T = (p: Vec2) => ({ x: p.x * place.scale + place.offset.x, y: p.y * place.scale + place.offset.y });
  const k = Math.max(2, Math.min(6, Math.round(n / 40) + 2));
  const corners = n > 2 * k + 2 ? openCorners(pts, opts.cornerAngle, k) : [];
  const cut = [0, ...corners, n - 1];
  const maxError = 0.35 + (1 - Math.max(0, Math.min(1, opts.detail))) * 2.4;
  const cubics: { c: Cubic; corner: boolean }[] = [];
  for (let i = 0; i < cut.length - 1; i++) {
    const run = pts.slice(cut[i], cut[i + 1] + 1);
    if (run.length < 2) continue;
    const fit = run.length === 2 ? [[run[0], run[0], run[1], run[1]] as Cubic] : fitCurve(run, maxError);
    fit.forEach((c, j) => cubics.push({ c, corner: j === 0 && i > 0 }));
  }
  if (!cubics.length) return [];
  const handle = (from: Vec2, to: Vec2): Vec2 | null => {
    const h = { x: to.x - from.x, y: to.y - from.y };
    return Math.hypot(h.x, h.y) < 1e-3 ? null : h;
  };
  const anchors: Anchor[] = cubics.map(({ c, corner }, i) => {
    const p = T(c[0]);
    const hout = handle(p, T(c[1]));
    const hin = i > 0 ? handle(p, T(cubics[i - 1].c[2])) : null;
    return { id: aid(), x: p.x, y: p.y, hin, hout, type: corner || !hin || !hout ? 'corner' : 'smooth' };
  });
  const last = cubics[cubics.length - 1].c;
  const pe = T(last[3]);
  anchors.push({ id: aid(), x: pe.x, y: pe.y, hin: handle(pe, T(last[2])), hout: null, type: 'corner' });
  return anchors;
}

// ---------------------------------------------------------------- colours

/** k-means palette of the given pixels (seeded with the most common, clearly different colours). */
function palette(img: TraceImage, pixels: number[], k: number): number[][] {
  const step = Math.max(1, Math.floor(pixels.length / 300000));
  const samples: number[][] = [];
  for (let i = 0; i < pixels.length; i += step) samples.push(rgb(img.data, pixels[i]));
  if (!samples.length) return [[255, 255, 255]];
  const d2 = (a: number[], b: number[]) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2;
  const hist = new Map<number, { n: number; c: number[] }>();
  for (const c of samples) {
    const key = ((c[0] >> 4) << 8) | ((c[1] >> 4) << 4) | (c[2] >> 4);
    const h = hist.get(key);
    if (h) {
      h.n++;
      h.c[0] += c[0];
      h.c[1] += c[1];
      h.c[2] += c[2];
    } else hist.set(key, { n: 1, c: c.slice() });
  }
  const bins = [...hist.values()].sort((a, b) => b.n - a.n);
  const minShare = Math.max(6, samples.length * 0.00005);
  const centers: number[][] = [];
  for (const bin of bins) {
    if (centers.length >= k || bin.n < minShare) break;
    const c = bin.c.map((v) => v / bin.n);
    if (centers.every((x) => d2(x, c) > 32 * 32)) centers.push(c);
  }
  if (!centers.length) centers.push(samples[0].slice());
  for (let it = 0; it < 6; it++) {
    const sum = centers.map(() => [0, 0, 0, 0]);
    for (const s of samples) {
      let bi = 0;
      let bd = Infinity;
      for (let j = 0; j < centers.length; j++) {
        const d = d2(s, centers[j]);
        if (d < bd) {
          bd = d;
          bi = j;
        }
      }
      sum[bi][0] += s[0];
      sum[bi][1] += s[1];
      sum[bi][2] += s[2];
      sum[bi][3]++;
    }
    sum.forEach((v, j) => v[3] && (centers[j] = [v[0] / v[3], v[1] / v[3], v[2] / v[3]]));
  }
  return centers;
}

/** Snaps colours that are almost pure white or black (paper and ink antialiasing tint them slightly). */
function tidy(c: number[]): number[] {
  if (Math.min(...c) > 232) return [255, 255, 255];
  if (Math.max(...c) < 30) return [17, 17, 17];
  return c;
}

/** Simple colour names, so the order list reads like "Orange 3" instead of "Shape 17". */
export function colourName(hexColor: string): string {
  const r = parseInt(hexColor.slice(1, 3), 16) / 255;
  const g = parseInt(hexColor.slice(3, 5), 16) / 255;
  const b = parseInt(hexColor.slice(5, 7), 16) / 255;
  const mx = Math.max(r, g, b);
  const mn = Math.min(r, g, b);
  const l = (mx + mn) / 2;
  const s = mx === mn ? 0 : (mx - mn) / (1 - Math.abs(2 * l - 1));
  if (l > 0.93) return 'White';
  if (l < 0.13) return 'Black';
  if (s < 0.15) return 'Grey';
  let h = 0;
  if (mx === r) h = ((g - b) / (mx - mn) + 6) % 6;
  else if (mx === g) h = (b - r) / (mx - mn) + 2;
  else h = (r - g) / (mx - mn) + 4;
  h *= 60;
  if ((h < 15 || h >= 330) && l > 0.7) return 'Pink';
  if (h < 15 || h >= 345) return 'Red';
  if (h < 40) return l < 0.35 ? 'Brown' : 'Orange';
  if (h < 68) return 'Yellow';
  if (h < 160) return 'Green';
  if (h < 200) return 'Teal';
  if (h < 255) return 'Blue';
  if (h < 290) return 'Purple';
  return 'Pink';
}

// ---------------------------------------------------------------- main

/**
 * Fills thin paper gaps that are closed in by ink (the white strip inside a
 * "double" line, where a picture draws each line as two thin edges), so the
 * pair thins to one centre line. `gap` is the widest strip to fill, in px.
 */
export function joinDoubleLines(ink: Uint8Array, W: number, H: number, gap: number): void {
  if (gap <= 0) return;
  const N = W * H;
  const paper = new Uint8Array(N);
  for (let p = 0; p < N; p++) paper[p] = ink[p] ? 0 : 1;
  const d = distanceInside(paper, W, H);
  const cc = components(paper, W, H, false, (v) => v === 1);
  const widest = new Float32Array(cc.sizes.length);
  const border = new Uint8Array(cc.sizes.length);
  for (let p = 0; p < N; p++) {
    const c = cc.label[p];
    if (c < 0) continue;
    if (d[p] > widest[c]) widest[c] = d[p];
    const x = p % W;
    if (x === 0 || x === W - 1 || p < W || p >= N - W) border[c] = 1;
  }
  // A strip `gap` px wide is at most about gap / 2 px from the ink on both sides.
  const limit = gap / 2 + 0.5;
  for (let p = 0; p < N; p++) {
    const c = cc.label[p];
    if (c >= 0 && !border[c] && widest[c] <= limit) ink[p] = 1;
  }
}

/** Most common half width on the skeleton (sorted): the real lines, even when big dark areas add long, wide skeleton runs. */
function lineHalf(sorted: number[]): number {
  const bins = new Map<number, number>();
  for (const v of sorted) { const b = Math.round(v); bins.set(b, (bins.get(b) ?? 0) + 1); }
  let best = 1, n = -1;
  for (const [b, c] of bins) if (b >= 1 && c > n) [best, n] = [b, c];
  return best;
}

/**
 * Ink → centre-line strokes. Solid areas far thicker than a line (pupils, a
 * black nose) are returned as a mask instead, to become filled shapes.
 */
function centreLines(img: TraceImage, ink: Uint8Array, o: TraceOptions, place: Placement, onProgress?: (f: number) => void, clean?: (c: number[]) => number[]) {
  const { width: W, height: H } = img;
  const N = W * H;
  const noise = Math.max(4, o.noise);
  // Without tiny specks.
  {
    const cc = components(ink, W, H, true, (v) => v === 1);
    for (let p = 0; p < N; p++) if (ink[p] && cc.sizes[cc.label[p]] < noise) ink[p] = 0;
  }
  joinDoubleLines(ink, W, H, o.joinGap ?? 0);
  const dist = distanceInside(ink, W, H);
  onProgress?.(0.1);
  // 2. Typical half width of a line (median distance on the skeleton).
  let skel = skeletonize(ink, W, H);
  const onSkel: number[] = [];
  for (let p = 0; p < N; p++) if (skel[p]) onSkel.push(dist[p]);
  onSkel.sort((a, b) => a - b);
  // Usually the median. But when big dark areas (a dark blue body, black
  // ears) make the median far wider than the most common line, the lines are
  // the most common width: otherwise every small part (an eye shine, a beak)
  // counts as "too small" and is lost, and a black eye becomes a ring of line.
  const median = onSkel.length ? onSkel[Math.floor(onSkel.length / 2)] : 1;
  const common = onSkel.length ? lineHalf(onSkel) : 1;
  // Dark hair adds many thick strands; the thin face lines still set the scale there.
  const typical = clean ? onSkel[Math.floor(onSkel.length * 0.3)] ?? 1 : median;
  const half = Math.max(1, typical > 2 * common && typical - common > 3 ? common : typical);
  // Shines: small light spots fully inside ink (the white dots in a black eye).
  // For finding solid areas they count as ink, so a shiny black eye is one
  // solid shape (with the shine on top), not a ring of line around the dot.
  const shine = new Uint8Array(N);
  {
    const cc = components(ink, W, H, false, (v) => v === 0);
    const edge = new Uint8Array(cc.sizes.length);
    for (let x = 0; x < W; x++) edge[cc.label[x]] = edge[cc.label[(H - 1) * W + x]] = 1;
    for (let y = 0; y < H; y++) edge[cc.label[y * W]] = edge[cc.label[y * W + W - 1]] = 1;
    const most = Math.PI * (3 * half) ** 2;
    // A shine is light (near white), not a coloured part such as an orange beak.
    const dim = new Uint8Array(cc.sizes.length);
    for (let p = 0; p < N; p++) {
      const c = cc.label[p];
      if (c < 0 || dim[c]) continue;
      const [r, g, b] = rgb(img.data, p);
      if (Math.min(r, g, b) < 170 && Math.max(r, g, b) - Math.min(r, g, b) > 40) dim[c] = 1;
    }
    for (let p = 0; p < N; p++) {
      const c = cc.label[p];
      if (c >= 0 && !edge[c] && !dim[c] && cc.sizes[c] <= most) shine[p] = 1;
    }
  }
  const solid = new Uint8Array(N);
  for (let p = 0; p < N; p++) solid[p] = ink[p] | shine[p];
  const sdist = distanceInside(solid, W, H);
  // 3. Solid dark areas: much thicker than a line.
  const thick = Math.max(2.4 * half, half + 3);
  const blob = new Uint8Array(N);
  /** Solid parts too long to be a round spot (a penguin's head, wings and body in one piece). */
  const big = new Uint8Array(N);
  {
    const q: number[] = [];
    const reachLeft = new Float32Array(N).fill(-1);
    for (let p = 0; p < N; p++)
      if (sdist[p] > thick) {
        blob[p] = 1;
        reachLeft[p] = sdist[p] + 0.5;
        q.push(p);
      }
    // Grow each thick core back out by its own radius, staying on ink.
    for (let i = 0; i < q.length; i++) {
      const p = q[i];
      const x = p % W;
      const y = (p - x) / W;
      for (let k = 0; k < 8; k += 2) {
        const xx = x + NX[k];
        const yy = y + NY[k];
        if (xx < 0 || yy < 0 || xx >= W || yy >= H) continue;
        const r = yy * W + xx;
        const left = reachLeft[p] - 1;
        if (!solid[r] || left <= 0 || reachLeft[r] >= left) continue;
        reachLeft[r] = left;
        blob[r] = 1;
        q.push(r);
      }
    }
    const cc = components(blob, W, H, false, (v) => v === 1);
    // A solid area is round-ish (a pupil). A long thick part is just a bolder line
    // (a thick roof edge): it stays a line, so the line is not cut there.
    const deepest = new Float32Array(cc.sizes.length);
    for (let p = 0; p < N; p++) if (blob[p] && sdist[p] > deepest[cc.label[p]]) deepest[cc.label[p]] = sdist[p];
    // Width of the line(s) leaving each solid area: when that is nearly as thick
    // as the area itself, the "area" is only the corner or bend of a bold line.
    const leaving = Array.from({ length: cc.sizes.length }, () => [] as number[]);
    for (let p = 0; p < N; p++) {
      if (!skel[p] || blob[p]) continue;
      const x = p % W;
      const y = (p - x) / W;
      const r = 3;
      search: for (let dy = -r; dy <= r; dy++)
        for (let dx = -r; dx <= r; dx++) {
          const xx = x + dx;
          const yy = y + dy;
          if (xx < 0 || yy < 0 || xx >= W || yy >= H || !blob[yy * W + xx]) continue;
          leaving[cc.label[yy * W + xx]].push(dist[p]);
          break search;
        }
    }
    const boldLine = (c: number) => {
      const ws = leaving[c].sort((a, b) => a - b);
      return ws.length >= 2 && ws[Math.floor(ws.length / 2)] >= 0.6 * deepest[c];
    };
    const solidEnough = (c: number) => cc.sizes[c] >= Math.max(noise, half * half * 12) && !boldLine(c);
    const roundish = (c: number) => cc.sizes[c] <= 16 * deepest[c] * deepest[c];
    // A big black part is long too, but far thicker than the lines. Drawn as a
    // line it would be one huge stroke, so it is a solid part with its own outline.
    // (A bold frame is thick as well, but even all along: that stays a line.)
    const along = Array.from({ length: cc.sizes.length }, () => [] as number[]);
    for (let p = 0; p < N; p++) if (skel[p] && blob[p]) along[cc.label[p]].push(dist[p]);
    const even = along.map((ds, c) => ds.sort((a, b) => a - b)[Math.floor(ds.length / 2)] >= 0.7 * deepest[c]);
    const isBig = (c: number) => solidEnough(c) && !roundish(c) && !even[c] && deepest[c] >= 3.5 * half;
    const isBlob = (c: number) => solidEnough(c) && (roundish(c) || isBig(c));
    for (let p = 0; p < N; p++) if (blob[p] && isBig(cc.label[p])) big[p] = 1;
    for (let p = 0; p < N; p++) if (blob[p] && !isBlob(cc.label[p])) blob[p] = 0;
    // Shines stay their own colour, on top of the solid shape; other shines are not special.
    // A shine is a small dot in a big dark shape. A light area that is a big
    // part of the "solid" shape is just a gap between lines (lines stay lines).
    const shineIn = new Float32Array(cc.sizes.length);
    for (let p = 0; p < N; p++) if (blob[p] && shine[p]) shineIn[cc.label[p]]++;
    for (let p = 0; p < N; p++) if (blob[p] && shineIn[cc.label[p]] > 0.25 * cc.sizes[cc.label[p]]) blob[p] = 0;
    for (let p = 0; p < N; p++) if (shine[p] && !blob[p]) shine[p] = 0;
    // The thin ink around a shine belongs to the solid shape too (no line remnant there).
    const near = new Float32Array(N).fill(-1);
    const q2: number[] = [];
    for (let p = 0; p < N; p++) if (shine[p]) { near[p] = thick; q2.push(p); }
    for (let i = 0; i < q2.length; i++) {
      const p = q2[i];
      const x = p % W;
      const y = (p - x) / W;
      for (let k = 0; k < 8; k += 2) {
        const xx = x + NX[k];
        const yy = y + NY[k];
        if (xx < 0 || yy < 0 || xx >= W || yy >= H) continue;
        const r = yy * W + xx;
        const left = near[p] - 1;
        if (!ink[r] || left <= 0 || near[r] >= left) continue;
        near[r] = left;
        blob[r] = 1;
        q2.push(r);
      }
    }
    for (let p = 0; p < N; p++) if (shine[p]) blob[p] = 0;
    // A big part narrows to a tip where it runs into a line: keep its ink down
    // to a little more than a line's thickness, or the tip is cut off round.
    const core = new Uint8Array(N);
    const q3: number[] = [];
    for (let p = 0; p < N; p++) if (big[p] && blob[p] && dist[p] > 1.4 * half) { core[p] = 1; q3.push(p); }
    const spread = (from: number[], ok: (r: number, p: number) => boolean) => {
      for (let i = 0; i < from.length; i++) {
        const p = from[i];
        const x = p % W;
        const y = (p - x) / W;
        for (let k = 0; k < 8; k += 2) {
          const xx = x + NX[k];
          const yy = y + NY[k];
          if (xx < 0 || yy < 0 || xx >= W || yy >= H) continue;
          const r = yy * W + xx;
          if (ink[r] && ok(r, p)) from.push(r);
        }
      }
    };
    spread(q3, (r) => !core[r] && dist[r] > 1.4 * half && !!(core[r] = 1));
    // ...and back out to the edge of the ink around that core.
    const left = new Float32Array(N).fill(-1);
    for (const p of q3) left[p] = dist[p] + 0.5;
    spread(q3.slice(), (r, p) => {
      if (left[p] - 1 <= 0 || left[r] >= left[p] - 1) return false;
      left[r] = left[p] - 1;
      return true;
    });
    for (let p = 0; p < N; p++) if (left[p] >= 0) blob[p] = big[p] = 1;
  }
  for (let p = 0; p < N; p++) if (blob[p]) skel[p] = 0;
  // Re-skeletonize lines that touched a blob so their ends are clean.
  skel = skeletonize(skel, W, H);
  onProgress?.(0.3);

  // 4. Line paths.
  const inkColor = (() => {
    let r = 0;
    let g = 0;
    let b = 0;
    let n = 0;
    for (let p = 0; p < N; p += 3)
      if (ink[p] && dist[p] >= 2) {
        const c = rgb(img.data, p);
        r += c[0];
        g += c[1];
        b += c[2];
        n++;
      }
    return n ? (clean ?? tidy)([r / n, g / n, b / n]) : [26, 26, 26];
  })();
  const { chains } = skeletonChains(skel, W, H);
  const spur = Math.max(3, Math.round(half * 2.5 + 2));
  const minLen = Math.max(3, Math.round(half * 1.5));
  const paths = joinChains(chains, W, spur, minLen);
  const iterations = 1 + Math.round(Math.max(0, Math.min(1, o.smoothing)) * 6);
  const lines: TracedLine[] = [];
  for (const path of paths) {
    const pts = path.pts.map((p) => ({ x: (p % W) + 0.5, y: Math.floor(p / W) + 0.5 }));
    const ws = path.pts.map((p) => dist[p]).sort((a, b) => a - b);
    const width = Math.max(1, 2 * ws[Math.floor(ws.length / 2)]) * place.scale;
    let anchors: Anchor[];
    let closed = path.closed;
    if (closed && pts.length >= 8) {
      anchors = fitLoop(smoothClosed(pts, iterations), { detail: o.detail * 0.8, cornerAngle: o.cornerAngle }, place);
      if (anchors.length < 2) closed = false;
    } else closed = false;
    if (!closed) anchors = fitOpen(smoothOpen(pts, iterations), { detail: o.detail * 0.8, cornerAngle: o.cornerAngle }, place);
    if (anchors!.length >= 2) lines.push({ anchors: anchors!, closed, width, color: toHex(inkColor) });
  }
  // Outline of the big solid parts, just inside their edge, so they are drawn
  // with the pen like the rest before they are filled.
  {
    const inner = new Uint8Array(N);
    let any = false;
    for (let p = 0; p < N; p++) if (big[p] && blob[p] && dist[p] > half) any = !!(inner[p] = 1);
    if (any)
      for (const loop of contours(inner, W, H)) {
        if (Math.abs(signedArea(loop)) < half * half * 12) continue;
        const anchors = fitLoop(smoothClosed(loop, iterations), { detail: o.detail * 0.8, cornerAngle: o.cornerAngle }, place);
        if (anchors.length >= 2) lines.push({ anchors, closed: true, width: Math.max(1, 2 * half) * place.scale, color: toHex(inkColor) });
      }
  }
  // 5. Dots and tiny dashes (eyes, a door knob): their skeleton is too short to
  // be a path, so they were lost. Each ink spot that no line or solid area
  // covers becomes one short, thick line across it.
  {
    const covered = new Uint8Array(N);
    for (const path of paths) for (const p of path.pts) covered[p] = 1;
    const cc = components(ink, W, H, true, (v) => v === 1);
    const hit = new Uint8Array(cc.sizes.length);
    for (let p = 0; p < N; p++) if (ink[p] && (covered[p] || blob[p])) hit[cc.label[p]] = 1;
    const acc = new Map<number, number[]>(); // n, sx, sy, sxx, syy, sxy, maxDist
    for (let p = 0; p < N; p++) {
      if (!ink[p]) continue;
      const c = cc.label[p];
      if (hit[c] || cc.sizes[c] < noise) continue;
      const x = (p % W) + 0.5;
      const y = Math.floor(p / W) + 0.5;
      const a = acc.get(c) ?? acc.set(c, [0, 0, 0, 0, 0, 0, 0]).get(c)!;
      a[0]++;
      a[1] += x;
      a[2] += y;
      a[3] += x * x;
      a[4] += y * y;
      a[5] += x * y;
      if (dist[p] > a[6]) a[6] = dist[p];
    }
    for (const [n, sx, sy, sxx, syy, sxy, r] of acc.values()) {
      const cx = sx / n;
      const cy = sy / n;
      const vxx = sxx / n - cx * cx;
      const vyy = syy / n - cy * cy;
      const vxy = sxy / n - cx * cy;
      // Long axis of the spot and its half length (uniform spread: half = sqrt(3 * variance)).
      const ang = 0.5 * Math.atan2(2 * vxy, vxx - vyy);
      const big = (vxx + vyy) / 2 + Math.sqrt(((vxx - vyy) / 2) ** 2 + vxy * vxy);
      const reach = Math.max(0.5, Math.sqrt(3 * big) - r);
      const dx = Math.cos(ang) * reach;
      const dy = Math.sin(ang) * reach;
      const anchors = fitOpen([{ x: cx - dx, y: cy - dy }, { x: cx + dx, y: cy + dy }], { detail: o.detail, cornerAngle: o.cornerAngle }, place);
      if (anchors.length >= 2) lines.push({ anchors, closed: false, width: Math.max(1, 2 * r) * place.scale, color: toHex(inkColor) });
    }
  }
  return { lines, blob, big, half, inkColor, shine };
}

/**
 * True when the picture is drawn with dark outlines (a cartoon or colouring
 * page): there is a fair amount of dark ink and it is thin, like lines, not
 * big dark areas. Such pictures must be traced the Cartoon way, or every
 * outline becomes two thin edges.
 */
export function hasOutlines(img: TraceImage): boolean {
  const { width: W, height: H } = img;
  const ink = inkMask(img, 90);
  let area = 0;
  for (let p = 0; p < ink.length; p++) area += ink[p];
  if (area < W * H * 0.005 || area > W * H * 0.45) return false;
  // Outlines are a few long connected lines; a photo has dark specks everywhere.
  const cc = components(ink, W, H, true, (v) => v === 1);
  const big = cc.sizes.slice().sort((a, b) => b - a).slice(0, 40).reduce((n, v) => n + v, 0);
  if (big < area * 0.7) return false;
  const skel = skeletonize(ink, W, H);
  let length = 0;
  for (let p = 0; p < skel.length; p++) length += skel[p];
  // Average ink width: area / centre-line length.
  return length > 0 && area / length <= Math.max(8, Math.max(W, H) * 0.04);
}

/** Line art: every dark (or, inverted, light) line becomes ONE stroke along its middle; solid areas become filled shapes. */
export function traceLineArt(img: TraceImage, o: TraceOptions, place: Placement = { scale: 1, offset: { x: 0, y: 0 } }, onProgress?: (f: number) => void): CartoonResult {
  const { width: W, height: H } = img;
  const N = W * H;
  const t = Math.max(1, Math.min(254, o.threshold));
  const ink = new Uint8Array(N);
  for (let p = 0; p < N; p++) {
    const [r, g, b] = rgb(img.data, p);
    const l = 0.299 * r + 0.587 * g + 0.114 * b;
    ink[p] = (o.invert ? l > t : l < t) ? 1 : 0;
  }
  const { lines, blob, big, half, inkColor } = centreLines(img, ink, o, place, onProgress);
  const fills: { shape: TracedShape; area: number }[] = [];
  const iterations = 1 + Math.round(Math.max(0, Math.min(1, o.smoothing)) * 6);
  const minArea = Math.max(4, o.noise, half * half * 4);
  const loops = contours(blob, W, H);
  for (const loop of loops) {
    const area = signedArea(loop);
    if (area < minArea) continue;
    const outer = fitLoop(smoothClosed(loop, iterations), o, place);
    if (outer.length >= 2) fills.push({ shape: { outer, holes: bigHoles(loop, loops, big, W, minArea, iterations, o, place), color: toHex(inkColor), level: 0 }, area });
  }
  fills.sort((a, b) => b.area - a.area);
  onProgress?.(1);
  return { lines, fills: fills.map((f) => f.shape) };
}

/**
 * Holes of a big solid part (a black ring of head, wings and body around a white
 * belly). They stay open: a filled hole would hide the belly under black.
 * Other shapes have none: smaller shapes are stacked on top of them.
 */
function bigHoles(outer: Vec2[], loops: Vec2[][], big: Uint8Array, W: number, minArea: number, iterations: number, o: TraceOptions, place: Placement): Anchor[][] {
  const isBig = outer.some((v) => big[Math.min(big.length - 1, v.y * W + v.x)] === 1);
  if (!isBig) return [];
  return loops
    .filter((l) => signedArea(l) <= -minArea && pointInPolygon({ x: l[0].x, y: l[0].y }, outer))
    .map((l) => fitLoop(smoothClosed(l, iterations), o, place))
    .filter((h) => h.length >= 2);
}

export function traceCartoon(img: TraceImage, o: TraceOptions, place: Placement = { scale: 1, offset: { x: 0, y: 0 } }, onProgress?: (f: number) => void): CartoonResult {
  const { width: W, height: H } = img;
  const N = W * H;
  const noise = Math.max(4, o.noise);
  // 1–4. Ink → centre lines (and solid dark areas).
  const inkBelow = Math.max(20, Math.min(230, o.threshold));
  let ink = cartoonInk(img, inkBelow);
  // Dark hair with black strands: the hair is a colour, only the strands are lines.
  // Everything that depends on `dark` below is only for such pictures; all others trace as before.
  const dark = darkAreas(img, ink, inkBelow);
  if (dark) ink = cartoonInk(img, inkBelow, true);
  if (dark) for (let p = 0; p < N; p++) if (dark[p]) ink[p] = 0;
  // Then black and the dark colour must stay two different colours.
  const clean = dark ? (c: number[]) => (Math.max(...c) < 30 ? c : tidy(c)) : tidy;
  const { lines, blob, big, half, shine } = centreLines(img, ink, o, place, onProgress, dark ? clean : undefined);
  const iterations = 1 + Math.round(Math.max(0, Math.min(1, o.smoothing)) * 6);
  onProgress?.(0.55);

  // 5. Colour areas between the lines.
  const paperPx: number[] = [];
  for (let p = 0; p < N; p++) if (!ink[p]) paperPx.push(p);
  const centers: number[][] = [];
  // Palette from flat pixels only: anti-aliased edge pixels are in-between colours that would waste palette slots.
  const flat = paperPx.filter((p) => {
    const x = p % W;
    if (x < 1 || x >= W - 1 || p < W || p >= N - W) return false;
    const i = p * 4;
    const d = img.data;
    for (const q of [p - 1, p + 1, p - W, p + W]) {
      const j = q * 4;
      if (Math.abs(d[i] - d[j]) + Math.abs(d[i + 1] - d[j + 1]) + Math.abs(d[i + 2] - d[j + 2]) > 24) return false;
    }
    return true;
  });
  const raw = palette(img, flat.length > 100 ? flat : paperPx, Math.max(2, Math.min(24, o.colors)));
  // Near-same colours (a slightly different red on the chimney and the roof, JPEG noise) become one.
  for (const c of raw.map(clean)) if (!centers.some((x) => (x[0] - c[0]) ** 2 + (x[1] - c[1]) ** 2 + (x[2] - c[2]) ** 2 < 30 * 30)) centers.push(c);
  const NONE = 255;
  const cls = new Uint8Array(N).fill(NONE);
  for (const p of paperPx) {
    const c = rgb(img.data, p);
    let bi = 0;
    let bd = Infinity;
    for (let j = 0; j < centers.length; j++) {
      const d = (c[0] - centers[j][0]) ** 2 + (c[1] - centers[j][1]) ** 2 + (c[2] - centers[j][2]) ** 2;
      if (d < bd) {
        bd = d;
        bi = j;
      }
    }
    cls[p] = bi;
  }
  // Blobs are their own (dark) class.
  const blobClass = centers.length;
  if (blobClass < NONE) {
    let r = 0;
    let g = 0;
    let b = 0;
    let n = 0;
    for (let p = 0; p < N; p++)
      if (blob[p]) {
        cls[p] = blobClass;
        const c = rgb(img.data, p);
        r += c[0];
        g += c[1];
        b += c[2];
        n++;
      }
    centers.push(n ? clean([r / n, g / n, b / n]) : [17, 17, 17]);
  }
  const cc = components(cls, W, H, false, (v) => v !== NONE);
  // Background: the class most common on the image border, in areas touching the border.
  const borderCount = new Map<number, number>();
  const borderComps = new Set<number>();
  const onBorder = (p: number) => {
    if (cls[p] === NONE) return;
    borderComps.add(cc.label[p]);
    borderCount.set(cls[p], (borderCount.get(cls[p]) ?? 0) + 1);
  };
  for (let x = 0; x < W; x++) {
    onBorder(x);
    onBorder((H - 1) * W + x);
  }
  for (let y = 0; y < H; y++) {
    onBorder(y * W);
    onBorder(y * W + W - 1);
  }
  let bgClass = -1;
  let bgN = -1;
  for (const [c, n] of borderCount) if (n > bgN) [bgClass, bgN] = [c, n];
  const isBg = (comp: number) => borderComps.has(comp) && cc.values[comp] === bgClass;
  // Region per pixel: kept components; specks, thin slivers (anti-aliased edges) and ink are grown into from their neighbours.
  const minArea = Math.max(noise, half * half * 4);
  const core = new Array<number>(cc.sizes.length).fill(0);
  // A pixel is "core" when the area reaches at least 3 px in all 8 directions; slivers have none.
  const R = 3;
  const offs = [-R, R, -R * W, R * W, -2 - 2 * W, 2 + 2 * W, 2 - 2 * W, -2 + 2 * W];
  for (let y = R; y < H - R; y++)
    for (let x = R; x < W - R; x++) {
      const p = y * W + x;
      const c = cc.label[p];
      if (c >= 0 && offs.every((d) => cc.label[p + d] === c)) core[c]++;
    }
  // A shine in a solid black eye is small, but it is a real part of the picture.
  const shiny = new Array<number>(cc.sizes.length).fill(0);
  for (let p = 0; p < N; p++) if (shine[p] && cc.label[p] >= 0) shiny[cc.label[p]]++;
  // (Only light areas: the in-between colours on the shine's soft edge are not kept.)
  const isShine = (c: number) => shiny[c] >= cc.sizes[c] * 0.5 && cc.sizes[c] >= noise && Math.min(...centers[cc.values[c]]) > 170;
  const wideEnough = (c: number) => cc.sizes[c] >= minArea && core[c] >= Math.max(4, minArea / 6);
  const thin = dark ? thinParts(img, cls, cc, centers, wideEnough, blobClass, minArea) : null;
  const keep = (c: number) => wideEnough(c) || isShine(c) || thin?.[c] === 1;
  const region = new Int32Array(N).fill(-1);
  const queue = new Int32Array(N);
  let qh = 0;
  let qt = 0;
  for (let p = 0; p < N; p++) {
    const c = cc.label[p];
    if (c < 0 || !keep(c)) continue;
    region[p] = c;
    queue[qt++] = p;
  }
  while (qh < qt) {
    const p = queue[qh++];
    const x = p % W;
    const y = (p - x) / W;
    for (let k = 0; k < 8; k += 2) {
      const xx = x + NX[k];
      const yy = y + NY[k];
      if (xx < 0 || yy < 0 || xx >= W || yy >= H) continue;
      const q = yy * W + xx;
      if (region[q] >= 0) continue;
      region[q] = region[p];
      queue[qt++] = q;
    }
  }
  // A colouring page (black lines on white, almost no other colour): every
  // white area is its own part (cap, band, body, heart), so it can be coloured
  // or revealed on its own. Merging them made the whole page one white shape.
  let inside = 0;
  let coloured = 0;
  for (let p = 0; p < N; p++) {
    const r = region[p];
    if (r < 0 || isBg(r) || ink[p]) continue;
    inside++;
    if (cc.values[r] !== bgClass) coloured++;
  }
  const colouringPage = inside > 0 && coloured < inside * 0.03;
  const keepApart = colouringPage ? (r: number) => isBg(r) || cc.values[r] === bgClass : isBg;
  mergeSameColour(region, cc.values, W, H, ink, keepApart, Math.max(4, Math.round(half * 3)), o.noMergeAt);
  onProgress?.(0.7);
  // Bounding boxes, so every region is traced on a small crop.
  const box = new Map<number, number[]>();
  for (let p = 0; p < N; p++) {
    const r = region[p];
    if (r < 0 || isBg(r)) continue;
    const x = p % W;
    const y = (p - x) / W;
    const b = box.get(r);
    if (!b) box.set(r, [x, y, x, y]);
    else {
      if (x < b[0]) b[0] = x;
      if (y < b[1]) b[1] = y;
      if (x > b[2]) b[2] = x;
      if (y > b[3]) b[3] = y;
    }
  }
  // Beside dark hair the solid black strands are shapes too. Each bigger area
  // reaches a little under the smaller shape next to it, so no white shows between them.
  const pixels = new Float64Array(cc.sizes.length);
  if (dark) for (let p = 0; p < N; p++) if (region[p] >= 0) pixels[region[p]]++;
  const found: { shape: TracedShape; area: number }[] = [];
  for (const [r, b] of box) {
    const under = dark ? 3 : 0;
    const x0 = Math.max(0, b[0] - under);
    const y0 = Math.max(0, b[1] - under);
    const x1 = Math.min(W - 1, b[2] + under);
    const y1 = Math.min(H - 1, b[3] + under);
    const bw = x1 - x0 + 1;
    const bh = y1 - y0 + 1;
    const m = new Uint8Array(bw * bh);
    for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) m[y * bw + x] = region[(y + y0) * W + x + x0] === r ? 1 : 0;
    for (let k = 0; k < under; k++) {
      const add: number[] = [];
      for (let y = 0; y < bh; y++)
        for (let x = 0; x < bw; x++) {
          const i = y * bw + x;
          const q = region[(y + y0) * W + x + x0];
          if (m[i] || q < 0 || q === r || isBg(q) || pixels[q] >= pixels[r]) continue;
          if ((x > 0 && m[i - 1]) || (x < bw - 1 && m[i + 1]) || (y > 0 && m[i - bw]) || (y < bh - 1 && m[i + bw])) add.push(i);
        }
      for (const i of add) m[i] = 1;
    }
    const local: Placement = { scale: place.scale, offset: { x: place.offset.x + x0 * place.scale, y: place.offset.y + y0 * place.scale } };
    const loops = contours(m, bw, bh);
    const bigHere = new Uint8Array(bw * bh);
    for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) bigHere[y * bw + x] = m[y * bw + x] & big[(y + y0) * W + x + x0];
    for (const loop of loops) {
      const area = signedArea(loop);
      if (area < (isShine(r) ? noise : minArea)) continue; // holes (negative) are filled: inner shapes stack on top.
      const outer = fitLoop(smoothClosed(loop, iterations), o, local);
      if (outer.length < 2) continue;
      const holes = bigHoles(loop, loops, bigHere, bw, minArea, iterations, o, local);
      found.push({ shape: { outer, holes, color: toHex(centers[cc.values[r]]), level: 0 }, area });
    }
  }
  found.sort((a, b) => b.area - a.area);
  onProgress?.(1);
  return { lines, fills: found.map((f) => f.shape), ...(dark ? { mixedWidths: true } : {}) };
}

/**
 * Thin colour areas that are real parts, not the soft edge between two colours:
 * the stripes of a shirt, the skin in a hair parting. Many of their pixels have
 * the palette colour itself (an edge is a mix).
 */
function thinParts(img: TraceImage, cls: Uint8Array, cc: ReturnType<typeof components>, centers: number[][], wideEnough: (c: number) => boolean, blobClass: number, minArea: number): Uint8Array {
  const pure = new Float64Array(cc.sizes.length);
  for (let p = 0; p < cls.length; p++) {
    const c = cc.label[p];
    if (c < 0) continue;
    const m = centers[cls[p]];
    const [r, g, b] = rgb(img.data, p);
    if ((r - m[0]) ** 2 + (g - m[1]) ** 2 + (b - m[2]) ** 2 < 40 * 40) pure[c]++;
  }
  const out = new Uint8Array(cc.sizes.length);
  for (let c = 0; c < out.length; c++) {
    if (wideEnough(c) || cc.values[c] === blobClass || cc.sizes[c] < Math.max(24, minArea) || pure[c] < cc.sizes[c] * 0.35) continue;
    out[c] = 1;
  }
  return out;
}

/**
 * One shape per part: areas of the same colour that only a line separates (the
 * bricks of a chimney, the panes of a window, a wall under a roof line) become
 * one shape. The line is drawn on top anyway, so the picture looks the same,
 * but the colouring has far fewer pieces. Areas must share a real stretch of
 * line (`minShared` px), not just touch at a corner. The background is never merged.
 * Rewrites `region` in place.
 */
export function mergeSameColour(region: Int32Array, value: number[], W: number, H: number, ink: Uint8Array, isBg: (r: number) => boolean, minShared: number, noMergeAt?: Uint8Array): void {
  const parent = new Int32Array(value.length);
  for (let i = 0; i < parent.length; i++) parent[i] = i;
  const find = (i: number): number => {
    while (parent[i] !== i) i = parent[i] = parent[parent[i]];
    return i;
  };
  const shared = new Map<number, number>();
  const n = value.length;
  const touch = (a: number, b: number) => {
    if (a < 0 || b < 0 || a === b || value[a] !== value[b] || isBg(a) || isBg(b)) return;
    const key = a < b ? a * n + b : b * n + a;
    shared.set(key, (shared.get(key) ?? 0) + 1);
  };
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const p = y * W + x;
      // Only where the two areas meet on a line (they were grown into it).
      if (!ink[p] || noMergeAt?.[p]) continue;
      if (x + 1 < W) touch(region[p], region[p + 1]);
      if (y + 1 < H) touch(region[p], region[p + W]);
    }
  for (const [key, count] of shared) {
    if (count < minShared) continue;
    const a = find(Math.floor(key / n));
    const b = find(key % n);
    if (a !== b) parent[Math.max(a, b)] = Math.min(a, b);
  }
  for (let p = 0; p < region.length; p++) if (region[p] >= 0) region[p] = find(region[p]);
}

function smoothClosed(pts: Vec2[], iterations: number): Vec2[] {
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
