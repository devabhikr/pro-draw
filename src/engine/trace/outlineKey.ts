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
import type { Placement, TraceImage, TraceOptions } from './trace';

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
  const mask = new Uint8Array(N);
  for (let p = 0; p < N; p++) mask[p] = key[p] !== NO_KEY && key[p] !== BLACK_KEY ? 1 : 0;
  const dist = distanceInside(mask, W, H);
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
  keys.forEach((k, n) => {
    const one = new Uint8ClampedArray(N * 4).fill(255);
    for (let p = 0; p < N; p++) if (key[p] === k) one[p * 4] = one[p * 4 + 1] = one[p * 4 + 2] = 0;
    const r = traceLineArt({ data: one, width: W, height: H }, { ...o, mode: 'shapes', threshold: 128, invert: false, centerline: true }, place);
    for (const l of r.lines) {
      lines.push({ ...l, color: '#1d1d24' });
      lineKeys.push(k);
    }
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
  return { lines, fills: res.fills, lineKeys, fillKeys, parts: [...parts.values()].sort((a, b) => a.key - b.key) };
}
