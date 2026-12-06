/**
 * "Trace by outline colour": for pictures made on purpose (for example with an
 * AI picture maker) where every PART has its own bright outline colour. The
 * outline colour tells the app which part a line belongs to and in which order
 * the parts are drawn and coloured:
 *
 *   1 red → 2 orange → 3 yellow → 4 green → 5 sky blue → 6 blue → 7 purple → 8 pink → black (small details, last)
 *
 * The fill colours inside must be soft (pastel) colours, so they never look
 * like an outline colour.
 *
 * How it works (the normal Cartoon trace is reused, not changed):
 * 1. Every pixel gets a key: one of the 8 bright outline colours, black, or none.
 *    Big solid bright areas are not outlines, so they keep their colour.
 * 2. A copy of the picture is made with every outline pixel painted black, and
 *    the Cartoon trace runs on it (centre lines + colour areas).
 * 3. Each traced line looks up the key under it in the original picture; each
 *    colour area looks at the outline around it. So every line and every area
 *    knows its part, and the parts are drawn in key order.
 *
 * Pure functions, no DOM: runs in its own worker and in unit tests.
 */
import type { Anchor } from '@/types/document';
import { components, distanceInside, traceCartoon, traceLineArt, type CartoonResult, type TracedLine } from './cartoon';
import { contours, fitLoop, signedArea, smoothLoop, type Placement, type TracedShape, type TraceImage, type TraceOptions } from './trace';

export interface OutlineKey {
  name: string;
  /** Hue in degrees (HSV). */
  hue: number;
  /** Swatch shown in the app and asked for in the prompt. */
  hex: string;
}

/** Drawing order of the parts. Index = part number − 1. Black (details) is always last. */
export const OUTLINE_KEYS: OutlineKey[] = [
  { name: 'Red', hue: 0, hex: '#ff0000' },
  { name: 'Orange', hue: 30, hex: '#ff8000' },
  { name: 'Yellow', hue: 58, hex: '#ffe600' },
  { name: 'Green', hue: 125, hex: '#00c000' },
  { name: 'Sky blue', hue: 190, hex: '#00c8ff' },
  { name: 'Blue', hue: 228, hex: '#0030ff' },
  { name: 'Purple', hue: 275, hex: '#8a00ff' },
  { name: 'Pink', hue: 318, hex: '#ff00c8' },
];
/** Key of black detail lines (eyes, mouth…): after all colour keys. */
export const BLACK_KEY = OUTLINE_KEYS.length;
export const NO_KEY = 255;

export const keyName = (k: number) => (k === BLACK_KEY ? 'Black (details)' : (OUTLINE_KEYS[k]?.name ?? '?'));
export const keyHex = (k: number) => (k === BLACK_KEY ? '#1d1d24' : (OUTLINE_KEYS[k]?.hex ?? '#888888'));

export interface OutlineKeyResult extends CartoonResult {
  /** Part key of each line (same index as `lines`). */
  lineKeys: number[];
  /** Part key of each fill (same index as `fills`). */
  fillKeys: number[];
  /** Keys found in the picture, in drawing order, with how many lines and colour areas each has. */
  parts: { key: number; lines: number; fills: number }[];
}

/** Key of one colour: a bright outline colour, black, or none (paper, soft fill colours). */
export function keyOf(r: number, g: number, b: number): number {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  if (max < 80) return BLACK_KEY;
  const s = max === 0 ? 0 : (max - min) / max;
  if (s < 0.55 || max < 110) return NO_KEY;
  let h: number;
  const d = max - min;
  if (max === r) h = ((g - b) / d) * 60;
  else if (max === g) h = ((b - r) / d) * 60 + 120;
  else h = ((r - g) / d) * 60 + 240;
  if (h < 0) h += 360;
  let best = 0;
  let bd = Infinity;
  OUTLINE_KEYS.forEach((k, i) => {
    const dh = Math.min(Math.abs(h - k.hue), 360 - Math.abs(h - k.hue));
    if (dh < bd) {
      bd = dh;
      best = i;
    }
  });
  return best;
}

/** Colour over white for pixel p. */
function rgb(data: Uint8ClampedArray, p: number): [number, number, number] {
  const i = p * 4;
  const a = data[i + 3] / 255;
  return [data[i] * a + 255 * (1 - a), data[i + 1] * a + 255 * (1 - a), data[i + 2] * a + 255 * (1 - a)];
}

/**
 * Key of every pixel. Only line-like pixels count: a big solid bright area (a
 * red apple filled bright red) is a colour area, not an outline, so it gets NO_KEY.
 */
export function keyMap(img: TraceImage, noise = 12): Uint8Array {
  const { width: W, height: H } = img;
  const N = W * H;
  const key = new Uint8Array(N).fill(NO_KEY);
  for (let p = 0; p < N; p++) {
    const [r, g, b] = rgb(img.data, p);
    key[p] = keyOf(r, g, b);
  }
  // Specks (JPEG noise, anti-aliasing) are not outlines.
  const cc = components(key, W, H, true, (v) => v !== NO_KEY);
  for (let p = 0; p < N; p++) if (key[p] !== NO_KEY && cc.sizes[cc.label[p]] < Math.max(4, noise)) key[p] = NO_KEY;
  // Solid areas: much thicker than a typical line. The typical half width is the
  // median distance of line pixels that are a local ridge of the distance map.
  // Distance inside each colour separately: where two outlines touch (an ear on the head) they are still two thin lines.
  const mask = new Uint8Array(N);
  for (let p = 0; p < N; p++) mask[p] = key[p] !== NO_KEY && key[p] !== BLACK_KEY ? 1 : 0;
  const dist = new Float32Array(N);
  const present = new Set<number>();
  for (let p = 0; p < N; p++) if (mask[p]) present.add(key[p]);
  for (const k of present) {
    const one = new Uint8Array(N);
    for (let p = 0; p < N; p++) one[p] = key[p] === k ? 1 : 0;
    const d = distanceInside(one, W, H);
    for (let p = 0; p < N; p++) if (one[p]) dist[p] = d[p];
  }
  const ridge: number[] = [];
  for (let y = 1; y < H - 1; y++)
    for (let x = 1; x < W - 1; x++) {
      const p = y * W + x;
      const v = dist[p];
      if (!v) continue;
      if (v >= dist[p - 1] && v >= dist[p + 1] && v >= dist[p - W] && v >= dist[p + W]) ridge.push(v);
    }
  if (!ridge.length) return key;
  ridge.sort((a, b) => a - b);
  const half = Math.max(1, ridge[Math.floor(ridge.length / 2)]);
  const thick = Math.max(2.5 * half, half + 4);
  // Grow every thick core back out over the same bright area: all of it is a colour area.
  const solid = new Uint8Array(N);
  const queue: number[] = [];
  for (let p = 0; p < N; p++)
    if (dist[p] > thick) {
      solid[p] = 1;
      queue.push(p);
    }
  for (let i = 0; i < queue.length; i++) {
    const p = queue[i];
    const x = p % W;
    for (const q of [x > 0 ? p - 1 : -1, x < W - 1 ? p + 1 : -1, p - W, p + W]) {
      if (q < 0 || q >= N || solid[q] || !mask[q] || key[q] !== key[p]) continue;
      solid[q] = 1;
      queue.push(q);
    }
  }
  for (let p = 0; p < N; p++) if (solid[p]) key[p] = NO_KEY;
  return key;
}

/** Points along a path (anchors and the middle of each curve), in document units. */
function samplePoints(anchors: Anchor[], closed: boolean): { x: number; y: number }[] {
  const out: { x: number; y: number }[] = [];
  const n = anchors.length;
  for (let i = 0; i < n; i++) {
    const a = anchors[i];
    out.push({ x: a.x, y: a.y });
    const b = anchors[i + 1] ?? (closed ? anchors[0] : null);
    if (!b) continue;
    // Handles are relative to their anchor.
    const c1 = a.hout ? { x: a.x + a.hout.x, y: a.y + a.hout.y } : a;
    const c2 = b.hin ? { x: b.x + b.hin.x, y: b.y + b.hin.y } : b;
    for (const t of [0.25, 0.5, 0.75]) {
      const u = 1 - t;
      out.push({
        x: u * u * u * a.x + 3 * u * u * t * c1.x + 3 * u * t * t * c2.x + t * t * t * b.x,
        y: u * u * u * a.y + 3 * u * u * t * c1.y + 3 * u * t * t * c2.y + t * t * t * b.y,
      });
    }
  }
  return out;
}

/** The key seen most often within `radius` px of the points (colour keys beat black). */
function vote(key: Uint8Array, W: number, H: number, pts: { x: number; y: number }[], place: Placement, radius: number): number {
  const counts = new Array<number>(BLACK_KEY + 1).fill(0);
  const r = Math.max(1, Math.round(radius));
  for (const pt of pts) {
    const cx = Math.round((pt.x - place.offset.x) / place.scale);
    const cy = Math.round((pt.y - place.offset.y) / place.scale);
    // Each point votes once per key it sees nearby, so a thick line does not outweigh a long thin one.
    const seen = new Set<number>();
    for (let dy = -r; dy <= r; dy++)
      for (let dx = -r; dx <= r; dx++) {
        if (dx * dx + dy * dy > r * r) continue;
        const x = cx + dx;
        const y = cy + dy;
        if (x < 0 || y < 0 || x >= W || y >= H) continue;
        const k = key[y * W + x];
        if (k !== NO_KEY) seen.add(k);
      }
    for (const k of seen) counts[k]++;
  }
  let best = -1;
  let bn = 0;
  for (let k = 0; k < BLACK_KEY; k++)
    if (counts[k] > bn) {
      bn = counts[k];
      best = k;
    }
  // Black only wins when it is clearly the outline (a detail line or a black part).
  if (best < 0 || counts[BLACK_KEY] > bn * 2) return BLACK_KEY;
  return best;
}

/** Box around a closed path, curves included (a circle can have only two anchors). */
function boxOf(a: Anchor[]) {
  const pts = samplePoints(a, true);
  const xs = pts.map((p) => p.x);
  const ys = pts.map((p) => p.y);
  return { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) };
}

/** Black ink on white where mask = 1, for the line tracer. */
function maskImage(mask: Uint8Array, W: number, H: number): TraceImage {
  const data = new Uint8ClampedArray(W * H * 4).fill(255);
  for (let p = 0; p < mask.length; p++) if (mask[p]) data[p * 4] = data[p * 4 + 1] = data[p * 4 + 2] = 0;
  return { data, width: W, height: H };
}

/**
 * The centre line of a thick line stops short of its real end (thinning eats
 * about half the width, more at a blunt end). Moves each open end out along the
 * line until the line's own pixels end, less half the width for the round cap.
 */
export function extendEnds(lines: TracedLine[], mask: Uint8Array, W: number, H: number, place: Placement): void {
  const inMask = (x: number, y: number) => {
    const xx = Math.round(x);
    const yy = Math.round(y);
    return xx >= 0 && yy >= 0 && xx < W && yy < H && mask[yy * W + xx] === 1;
  };
  for (const l of lines) {
    if (l.closed || l.anchors.length < 2) continue;
    const w = l.width / place.scale;
    const n = l.anchors.length;
    for (const [i, j, handle] of [
      [0, 1, 'hout'],
      [n - 1, n - 2, 'hin'],
    ] as const) {
      const a = l.anchors[i];
      const b = l.anchors[j];
      const h = a[handle];
      // Direction out of the line: away from its handle, or away from the next anchor.
      let dx = h && Math.hypot(h.x, h.y) > 1e-6 ? -h.x : a.x - b.x;
      let dy = h && Math.hypot(h.x, h.y) > 1e-6 ? -h.y : a.y - b.y;
      const len = Math.hypot(dx, dy);
      if (len < 1e-6) continue;
      dx /= len;
      dy /= len;
      const px = (a.x - place.offset.x) / place.scale;
      const py = (a.y - place.offset.y) / place.scale;
      let t = 0;
      const max = Math.max(4, w * 3);
      while (t < max && inMask(px + dx * (t + 1), py + dy * (t + 1))) t++;
      const move = t - w / 2;
      if (move <= 0.5) continue;
      l.anchors[i] = { ...a, x: a.x + dx * move * place.scale, y: a.y + dy * move * place.scale };
    }
  }
}

let nextId = 0;
const aid = () => `k${Date.now().toString(36)}${(nextId++).toString(36)}`;

/**
 * Short thick strokes (a whisker) can vanish when thinned: the line tracer
 * takes them for spurs. Every piece of this colour that no traced line or
 * solid shape covers gets a straight line along its length.
 */
export function addMissedStrokes(lines: TracedLine[], solids: TracedShape[], mask: Uint8Array, W: number, H: number, place: Placement, noise: number): void {
  const covered = new Uint8Array(W * H);
  const mark = (x: number, y: number, r: number) => {
    const R = Math.ceil(r);
    for (let dy = -R; dy <= R; dy++)
      for (let dx = -R; dx <= R; dx++) {
        if (dx * dx + dy * dy > r * r) continue;
        const xx = Math.round(x) + dx;
        const yy = Math.round(y) + dy;
        if (xx >= 0 && yy >= 0 && xx < W && yy < H) covered[yy * W + xx] = 1;
      }
  };
  const ws: number[] = [];
  for (const l of lines) {
    const w = l.width / place.scale;
    ws.push(w);
    const pts = samplePoints(l.anchors, l.closed);
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i];
      const b = pts[i + 1] ?? (l.closed ? pts[0] : a);
      const steps = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / place.scale));
      for (let s = 0; s <= steps; s++) mark((a.x + ((b.x - a.x) * s) / steps - place.offset.x) / place.scale, (a.y + ((b.y - a.y) * s) / steps - place.offset.y) / place.scale, w / 2 + 2);
    }
  }
  const boxes = solids.map((f) => boxOf(f.outer));
  const cc = components(mask, W, H, true, (v) => v === 1);
  const n = cc.sizes.length;
  const stat = Array.from({ length: n }, () => ({ n: 0, cov: 0, sx: 0, sy: 0, sxx: 0, syy: 0, sxy: 0 }));
  for (let p = 0; p < W * H; p++) {
    const c = cc.label[p];
    if (c < 0 || cc.values[c] !== 1) continue;
    const x = p % W;
    const y = (p - x) / W;
    const st = stat[c];
    st.n++;
    const dx = x * place.scale + place.offset.x;
    const dy = y * place.scale + place.offset.y;
    if (covered[p] || boxes.some((b) => dx >= b.x0 && dx <= b.x1 && dy >= b.y0 && dy <= b.y1)) st.cov++;
    st.sx += x;
    st.sy += y;
    st.sxx += x * x;
    st.syy += y * y;
    st.sxy += x * y;
  }
  ws.sort((a, b) => a - b);
  for (const st of stat) {
    if (st.n < Math.max(noise, 20) || st.cov > st.n * 0.4) continue;
    const mx = st.sx / st.n;
    const my = st.sy / st.n;
    const cxx = st.sxx / st.n - mx * mx;
    const cyy = st.syy / st.n - my * my;
    const cxy = st.sxy / st.n - mx * my;
    // Long axis of the piece.
    const ang = 0.5 * Math.atan2(2 * cxy, cxx - cyy);
    const ux = Math.cos(ang);
    const uy = Math.sin(ang);
    const along = Math.sqrt(Math.max(0, (cxx + cyy) / 2 + Math.sqrt(((cxx - cyy) / 2) ** 2 + cxy * cxy)));
    const across = Math.sqrt(Math.max(0, (cxx + cyy) / 2 - Math.sqrt(((cxx - cyy) / 2) ** 2 + cxy * cxy)));
    // Half length of a bar is about √3 × its spread; the width likewise.
    const width = Math.max(2, Math.min(across * Math.sqrt(12), ws.length ? ws[Math.floor(ws.length / 2)] * 1.5 : Infinity));
    const half = Math.max(0, along * Math.sqrt(3) - width / 2);
    if (half < 1) continue;
    const pt = (t: number): Anchor => ({ id: aid(), x: (mx + ux * t) * place.scale + place.offset.x, y: (my + uy * t) * place.scale + place.offset.y, hin: null, hout: null, type: 'corner' });
    lines.push({ anchors: [pt(-half), pt(half)], closed: false, width: width * place.scale, color: '#1d1d24' });
  }
}

/**
 * Solid black areas (eyes, a nose) in their real shape: every pixel much deeper
 * inside the ink than a line is wide is a centre, and the area is the union of
 * the round discs around those centres (so a round eye stays round).
 */
export function solidAreas(mask: Uint8Array, W: number, H: number, o: TraceOptions, place: Placement): TracedShape[] {
  const N = W * H;
  const dist = distanceInside(mask, W, H);
  const ridge: number[] = [];
  for (let y = 1; y < H - 1; y++)
    for (let x = 1; x < W - 1; x++) {
      const p = y * W + x;
      const v = dist[p];
      if (v && v >= dist[p - 1] && v >= dist[p + 1] && v >= dist[p - W] && v >= dist[p + W]) ridge.push(v);
    }
  if (!ridge.length) return [];
  ridge.sort((a, b) => a - b);
  const half = Math.max(1, ridge[Math.floor(ridge.length / 2)]);
  const thick = Math.max(2.4 * half, half + 3);
  const blob = new Uint8Array(N);
  for (let p = 0; p < N; p++) {
    if (dist[p] <= thick) continue;
    const cx = p % W;
    const cy = (p - cx) / W;
    const r = dist[p] + 0.5;
    const R = Math.ceil(r);
    for (let dy = -R; dy <= R; dy++)
      for (let dx = -R; dx <= R; dx++) {
        if (dx * dx + dy * dy > r * r) continue;
        const x = cx + dx;
        const y = cy + dy;
        if (x >= 0 && y >= 0 && x < W && y < H && mask[y * W + x]) blob[y * W + x] = 1;
      }
  }
  const out: { shape: TracedShape; area: number }[] = [];
  const iterations = 2 + Math.round(Math.max(0, Math.min(1, o.smoothing)) * 6);
  for (const loop of contours(blob, W, H)) {
    const area = signedArea(loop);
    if (area < Math.max(o.noise, half * half * 6)) continue;
    const outer = fitLoop(smoothLoop(loop, iterations), { detail: o.detail, cornerAngle: Math.max(o.cornerAngle, 100) }, place);
    if (outer.length >= 2) out.push({ shape: { outer, holes: [], color: '#1d1d24', level: 0 }, area });
  }
  return out.sort((a, b) => b.area - a.area).map((x) => x.shape);
}

/**
 * A part's outline is cut where another part's outline lies on top of it (the
 * ears sit on the head circle). Two line ends of the same colour are joined
 * when the straight way between them runs (almost) all over outline pixels,
 * so the join is hidden under the other line. A gap under a colour area (the
 * body behind the head) stays open: a line there would cross the front part.
 * Draws the joins into `mask`; true when anything was joined.
 */
export function bridgeGaps(mask: Uint8Array, key: Uint8Array, k: number, lines: TracedLine[], W: number, H: number, place: Placement): boolean {
  const ends: { x: number; y: number; line: number }[] = [];
  const ws: number[] = [];
  lines.forEach((l, i) => {
    ws.push(l.width / place.scale);
    if (l.closed || l.anchors.length < 2) return;
    for (const a of [l.anchors[0], l.anchors[l.anchors.length - 1]]) ends.push({ x: (a.x - place.offset.x) / place.scale, y: (a.y - place.offset.y) / place.scale, line: i });
  });
  if (ends.length < 2) return false;
  ws.sort((a, b) => a - b);
  const width = Math.max(2, ws[Math.floor(ws.length / 2)]);
  const maxLen = Math.max(W, H) * 0.35;
  const inkNear = (x: number, y: number) => {
    const r = Math.max(2, Math.round(width / 3));
    for (let dy = -r; dy <= r; dy++)
      for (let dx = -r; dx <= r; dx++) {
        const xx = Math.round(x) + dx;
        const yy = Math.round(y) + dy;
        if (xx < 0 || yy < 0 || xx >= W || yy >= H) continue;
        const v = key[yy * W + xx];
        if (v !== NO_KEY) return true;
      }
    return false;
  };
  const pairs: { i: number; j: number; d: number }[] = [];
  for (let i = 0; i < ends.length; i++)
    for (let j = i + 1; j < ends.length; j++) {
      const a = ends[i];
      const b = ends[j];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      if (d > maxLen || d < 1) continue;
      // Both ends of one line: only when it is long enough to be a loop.
      if (a.line === b.line && lines[a.line].anchors.length < 3) continue;
      const steps = Math.ceil(d);
      let on = 0;
      for (let s = 0; s <= steps; s++) if (inkNear(a.x + ((b.x - a.x) * s) / steps, a.y + ((b.y - a.y) * s) / steps)) on++;
      // The gap must be under ANOTHER part's outline, not just paper next to this one.
      let other = 0;
      for (let s = 1; s < steps; s++) {
        const x = Math.round(a.x + ((b.x - a.x) * s) / steps);
        const y = Math.round(a.y + ((b.y - a.y) * s) / steps);
        const v = key[y * W + x];
        if (v !== NO_KEY && v !== k) other++;
      }
      if (on / (steps + 1) >= 0.9 && other >= Math.min(steps - 1, width) * 0.5) pairs.push({ i, j, d });
    }
  pairs.sort((a, b) => a.d - b.d);
  const used = new Set<number>();
  let joined = false;
  const r = width / 2;
  for (const { i, j } of pairs) {
    if (used.has(i) || used.has(j)) continue;
    used.add(i);
    used.add(j);
    joined = true;
    const a = ends[i];
    const b = ends[j];
    const steps = Math.ceil(Math.hypot(a.x - b.x, a.y - b.y));
    for (let s = 0; s <= steps; s++) {
      const cx = a.x + ((b.x - a.x) * s) / steps;
      const cy = a.y + ((b.y - a.y) * s) / steps;
      for (let dy = -Math.ceil(r); dy <= Math.ceil(r); dy++)
        for (let dx = -Math.ceil(r); dx <= Math.ceil(r); dx++) {
          if (dx * dx + dy * dy > r * r) continue;
          const x = Math.round(cx) + dx;
          const y = Math.round(cy) + dy;
          if (x >= 0 && y >= 0 && x < W && y < H) mask[y * W + x] = 1;
        }
    }
  }
  return joined;
}

/**
 * Traces a picture whose parts have different outline colours. Lines come out
 * black (they are drawn in the video as normal pencil lines); colour areas keep
 * their colour from the picture.
 */
export function traceByOutlineColour(img: TraceImage, o: TraceOptions, place: Placement = { scale: 1, offset: { x: 0, y: 0 } }, onProgress?: (f: number) => void): OutlineKeyResult {
  const { width: W, height: H } = img;
  const N = W * H;
  const key = keyMap(img, o.noise);
  onProgress?.(0.05);
  // Copy with every outline pixel black: then the Cartoon trace sees normal black outlines.
  // Same-colour areas are only joined across black detail lines, never across a part's outline.
  const data = new Uint8ClampedArray(img.data);
  const noMergeAt = new Uint8Array(N);
  const present = new Map<number, number>();
  for (let p = 0; p < N; p++)
    if (key[p] !== NO_KEY) {
      const i = p * 4;
      data[i] = data[i + 1] = data[i + 2] = 0;
      data[i + 3] = 255;
      if (key[p] !== BLACK_KEY) noMergeAt[p] = 1;
      present.set(key[p], (present.get(key[p]) ?? 0) + 1);
    }
  const res = traceCartoon({ data, width: W, height: H }, { ...o, mode: 'cartoon', threshold: Math.max(o.threshold, 60), noMergeAt }, place, (f) => onProgress?.(0.05 + f * 0.45));
  // Lines: traced one outline colour at a time, so a part's line never runs on into the next part's line.
  const lines: TracedLine[] = [];
  const lineKeys: number[] = [];
  const keys = [...present.keys()].filter((k) => present.get(k)! >= Math.max(4, o.noise)).sort((a, b) => a - b);
  const blobs: TracedShape[] = [];
  const lineOpts: TraceOptions = { ...o, mode: 'shapes', threshold: 128, invert: false, centerline: true };
  keys.forEach((k, n) => {
    const mask = new Uint8Array(N);
    for (let p = 0; p < N; p++) if (key[p] === k) mask[p] = 1;
    let r = traceLineArt(maskImage(mask, W, H), lineOpts, place);
    extendEnds(r.lines, mask, W, H, place);
    // Close the gaps where another part's outline lies on top of this one (a head circle under the ears).
    if (k !== BLACK_KEY && bridgeGaps(mask, key, k, r.lines, W, H, place)) {
      r = traceLineArt(maskImage(mask, W, H), lineOpts, place);
      extendEnds(r.lines, mask, W, H, place);
    }
    const solids = k === BLACK_KEY ? solidAreas(mask, W, H, o, place) : [];
    addMissedStrokes(r.lines, solids, mask, W, H, place, o.noise);
    for (const l of r.lines) {
      lines.push({ ...l, color: '#1d1d24' });
      lineKeys.push(k);
    }
    // Solid black areas (eyes, a nose) are filled shapes, not lines.
    blobs.push(...solids);
    onProgress?.(0.5 + ((n + 1) / keys.length) * 0.45);
  });
  // Colour areas reach to the middle of the lines around them: look a little further out.
  const ws = lines.map((l) => l.width / place.scale).sort((a, b) => a - b);
  const lineW = ws.length ? ws[Math.floor(ws.length / 2)] : 4;
  const fillKeys = res.fills.map((f) => {
    // Solid black areas (pupils) are details.
    const c = f.color.replace('#', '');
    const v = Math.max(parseInt(c.slice(0, 2), 16), parseInt(c.slice(2, 4), 16), parseInt(c.slice(4, 6), 16));
    if (v < 80) return BLACK_KEY;
    return vote(key, W, H, samplePoints(f.outer, true), place, lineW / 2 + 3);
  });
  const parts = new Map<number, { key: number; lines: number; fills: number }>();
  const part = (k: number) => parts.get(k) ?? parts.set(k, { key: k, lines: 0, fills: 0 }).get(k)!;
  lineKeys.forEach((k) => part(k).lines++);
  fillKeys.forEach((k) => part(k).fills++);
  onProgress?.(1);
  // Black blobs on top of everything, unless the Cartoon trace already found them.
  const dark = res.fills.filter((_, i) => fillKeys[i] === BLACK_KEY).map((f) => boxOf(f.outer));
  const fills = res.fills.slice();
  for (const b of blobs) {
    const bb = boxOf(b.outer);
    const cx = (bb.x0 + bb.x1) / 2;
    const cy = (bb.y0 + bb.y1) / 2;
    if (dark.some((d) => cx > d.x0 && cx < d.x1 && cy > d.y0 && cy < d.y1)) continue;
    fills.push(b);
    fillKeys.push(BLACK_KEY);
    part(BLACK_KEY).fills++;
  }
  return { lines, fills, lineKeys, fillKeys, parts: [...parts.values()].sort((a, b) => a.key - b.key) };
}
