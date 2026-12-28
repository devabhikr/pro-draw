/** Small path helper for the letter videos: absolute M, L, C, Q and Z only. */

export type Pt = [number, number];

export interface Line {
  /** Points along the line, about 6 px apart. */
  pts: Pt[];
  length: number;
  /** Left, top, right, bottom. */
  box: [number, number, number, number];
  /** For the canvas (made when it is first drawn). */
  path(): Path2D;
}

const STEP = 6;
const cache = new Map<string, Line>();

export const lerp = (a: number, b: number, k: number) => a + (b - a) * k;

export function lengthOf(pts: Pt[]): number {
  let s = 0;
  for (let i = 1; i < pts.length; i++) s += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
  return s;
}

/** The place at `k` (0..1) of a line of points. */
export function at(pts: Pt[], k: number): Pt {
  const m = Math.min(1, Math.max(0, k)) * (pts.length - 1);
  const n = Math.floor(m);
  const q = pts[Math.min(n + 1, pts.length - 1)];
  return [lerp(pts[n][0], q[0], m - n), lerp(pts[n][1], q[1], m - n)];
}

function flatten(d: string): Pt[] {
  const out: Pt[] = [];
  let start: Pt = [0, 0];
  let p: Pt = [0, 0];
  for (const [, cmd, rest] of d.matchAll(/([MLCQZ])([^MLCQZ]*)/g)) {
    const v = (rest.match(/-?\d+(\.\d+)?/g) ?? []).map(Number);
    if (cmd === 'Z') {
      out.push((p = start));
      continue;
    }
    const size = cmd === 'C' ? 6 : cmd === 'Q' ? 4 : 2;
    for (let i = 0; i + size <= v.length; i += size) {
      const end: Pt = [v[i + size - 2], v[i + size - 1]];
      if (cmd === 'M') start = end;
      if (size > 2) {
        const a: Pt = [v[i], v[i + 1]];
        const b: Pt = size === 6 ? [v[i + 2], v[i + 3]] : a;
        for (let j = 1; j < 24; j++) {
          const t = j / 24;
          const u = 1 - t;
          const mix = (o: 0 | 1) => (size === 6 ? u * u * u * p[o] + 3 * u * u * t * a[o] + 3 * u * t * t * b[o] + t * t * t * end[o] : u * u * p[o] + 2 * u * t * a[o] + t * t * end[o]);
          out.push([mix(0), mix(1)]);
        }
      }
      out.push((p = end));
    }
  }
  return out;
}

/** Same line, with points an even distance apart (so the pencil moves at one speed). */
function even(raw: Pt[], length: number): Pt[] {
  const n = Math.max(8, Math.ceil(length / STEP));
  const out: Pt[] = [];
  let i = 1;
  let gone = 0;
  for (let k = 0; k <= n; k++) {
    const want = (length * k) / n;
    while (i < raw.length - 1 && gone + Math.hypot(raw[i][0] - raw[i - 1][0], raw[i][1] - raw[i - 1][1]) < want) {
      gone += Math.hypot(raw[i][0] - raw[i - 1][0], raw[i][1] - raw[i - 1][1]);
      i++;
    }
    const seg = Math.hypot(raw[i][0] - raw[i - 1][0], raw[i][1] - raw[i - 1][1]) || 1;
    const f = Math.min(1, (want - gone) / seg);
    out.push([lerp(raw[i - 1][0], raw[i][0], f), lerp(raw[i - 1][1], raw[i][1], f)]);
  }
  return out;
}

export function lineOf(d: string): Line {
  let l = cache.get(d);
  if (!l) {
    const raw = flatten(d);
    const length = lengthOf(raw);
    const pts = even(raw, length);
    const xs = raw.map((p) => p[0]);
    const ys = raw.map((p) => p[1]);
    let path: Path2D | null = null;
    l = { pts, length, box: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)], path: () => (path ??= new Path2D(d)) };
    cache.set(d, l);
  }
  return l;
}

/** The brush's way through a box: side to side, going down. */
export function zigzag([x0, y0, x1, y1]: [number, number, number, number], w: number): string {
  const n = Math.max(1, Math.ceil((y1 - y0) / (w * 0.55)));
  let d = `M ${x0} ${y0}`;
  for (let i = 0; i < n; i++) d += ` L ${i % 2 ? x0 : x1} ${y0 + ((i + 1) * (y1 - y0)) / n}`;
  return d;
}

// ---------------------------------------------------------------- shapes

const r1 = (v: number) => Math.round(v * 10) / 10;

/** Circle or oval, from the top, clockwise. */
export function circ(x: number, y: number, r: number, q = r): string {
  const a = r * 0.5523;
  const b = q * 0.5523;
  const p = (dx: number, dy: number) => `${r1(x + dx)} ${r1(y + dy)}`;
  return `M ${p(0, -q)} C ${p(a, -q)} ${p(r, -b)} ${p(r, 0)} C ${p(r, b)} ${p(a, q)} ${p(0, q)} C ${p(-a, q)} ${p(-r, b)} ${p(-r, 0)} C ${p(-r, -b)} ${p(-a, -q)} ${p(0, -q)} Z`;
}
/** Triangle with its tip at x, y. */
export const tri = (x: number, y: number, w: number, h: number) => `M ${x} ${y} L ${x + w / 2} ${y + h} L ${x - w / 2} ${y + h} Z`;
export const rect = (x: number, y: number, w: number, h: number) => `M ${x} ${y} L ${x + w} ${y} L ${x + w} ${y + h} L ${x} ${y + h} Z`;
/** The same line on the other side of the page (the page is 1080 wide). */
export function mirror(d: string): string {
  let i = 0;
  return d.replace(/-?\d+(\.\d+)?/g, (v) => (i++ % 2 ? v : String(1080 - Number(v))));
}
