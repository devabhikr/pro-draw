/** Small pixel-grid tools for the painter plan: distances, growing, shrinking, holes, colour distance. */
import { components } from '../trace/cartoon';

export type Mask = Uint8Array;

/**
 * For every pixel: the nearest pixel where `on` is set, and the distance to it (exact, linear time).
 * With no pixel set, `index` is -1 and the distance is Infinity.
 */
export function nearest(on: ArrayLike<number>, W: number, H: number): { index: Int32Array; dist: Float32Array } {
  const N = W * H;
  const INF = 1e9;
  const gy = new Int32Array(N); // row of the nearest set pixel in this column
  const g = new Float32Array(N);
  for (let x = 0; x < W; x++) {
    let last = -1;
    for (let y = 0; y < H; y++) {
      const i = y * W + x;
      if (on[i]) last = y;
      gy[i] = last;
      g[i] = last < 0 ? INF : y - last;
    }
    last = -1;
    for (let y = H - 1; y >= 0; y--) {
      const i = y * W + x;
      if (on[i]) last = y;
      if (last >= 0 && last - y < g[i]) {
        g[i] = last - y;
        gy[i] = last;
      }
    }
  }
  const index = new Int32Array(N).fill(-1);
  const dist = new Float32Array(N).fill(Infinity);
  const v = new Int32Array(W);
  const z = new Float64Array(W + 1);
  for (let y = 0; y < H; y++) {
    const r = y * W;
    let k = -1;
    for (let q = 0; q < W; q++) {
      const f = g[r + q];
      if (f >= INF) continue;
      const fq = f * f + q * q;
      let s = -Infinity;
      while (k >= 0) {
        const p = v[k];
        s = (fq - (g[r + p] * g[r + p] + p * p)) / (2 * (q - p));
        if (s > z[k]) break;
        k--;
      }
      if (k < 0) s = -Infinity;
      k++;
      v[k] = q;
      z[k] = s;
      z[k + 1] = Infinity;
    }
    if (k < 0) continue;
    let j = 0;
    for (let x = 0; x < W; x++) {
      while (z[j + 1] < x) j++;
      const p = v[j];
      index[r + x] = gy[r + p] * W + p;
      dist[r + x] = Math.sqrt((x - p) * (x - p) + g[r + p] * g[r + p]);
    }
  }
  return { index, dist };
}

/** Distance from each set pixel to the outside of the mask. The picture's edge is not an outside unless `edge` is set. */
export function inside(mask: Mask, W: number, H: number, edge = false): Float32Array {
  const off = new Uint8Array(W * H);
  let any = false;
  for (let i = 0; i < off.length; i++) if (!mask[i]) (off[i] = 1), (any = true);
  const d = any ? nearest(off, W, H).dist : new Float32Array(W * H).fill(Math.max(W, H));
  if (edge) for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) d[y * W + x] = Math.min(d[y * W + x], x + 1, y + 1, W - x, H - y);
  return d;
}

export function grow(mask: Mask, W: number, H: number, r: number): Mask {
  const d = nearest(mask, W, H).dist;
  return mask.map((_, i) => (d[i] <= r ? 1 : 0));
}

export function shrink(mask: Mask, W: number, H: number, r: number): Mask {
  const d = inside(mask, W, H);
  return mask.map((m, i) => (m && d[i] > r ? 1 : 0));
}

export const close = (m: Mask, W: number, H: number, r: number) => shrink(grow(m, W, H, r), W, H, r);

export interface Part {
  area: number;
  /** Middle and box, px. */
  x: number;
  y: number;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  px: Int32Array;
}

/** The connected parts of a mask (biggest first), without those under `min` px. */
export function parts(mask: Mask, W: number, H: number, min = 1): Part[] {
  const { label, sizes } = components(mask, W, H, true, (v) => v > 0);
  const out = new Map<number, Part & { n: number }>();
  for (let i = 0; i < label.length; i++) {
    const c = label[i];
    if (c < 0 || !mask[i] || sizes[c] < min) continue;
    const x = i % W;
    const y = (i / W) | 0;
    let p = out.get(c);
    if (!p) out.set(c, (p = { area: sizes[c], x: 0, y: 0, x0: x, y0: y, x1: x, y1: y, px: new Int32Array(sizes[c]), n: 0 }));
    p.px[p.n++] = i;
    p.x += x;
    p.y += y;
    if (x < p.x0) p.x0 = x;
    if (x > p.x1) p.x1 = x;
    if (y > p.y1) p.y1 = y;
  }
  const list = [...out.values()];
  for (const p of list) {
    p.x /= p.area;
    p.y /= p.area;
  }
  return list.sort((a, b) => b.area - a.area);
}

export function maskOf(px: ArrayLike<number>, N: number): Mask {
  const m = new Uint8Array(N);
  for (let i = 0; i < px.length; i++) m[px[i]] = 1;
  return m;
}

export type Rgb = [number, number, number];
export type Lab = [number, number, number];

const lin = new Float32Array(256).map((_, i) => (i / 255 <= 0.04045 ? i / 255 / 12.92 : Math.pow((i / 255 + 0.055) / 1.055, 2.4)));
const f = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);

export function lab(r: number, g: number, b: number): Lab {
  const R = lin[r | 0];
  const G = lin[g | 0];
  const B = lin[b | 0];
  const x = f((0.4124 * R + 0.3576 * G + 0.1805 * B) / 0.95047);
  const y = f(0.2126 * R + 0.7152 * G + 0.0722 * B);
  const z = f((0.0193 * R + 0.1192 * G + 0.9505 * B) / 1.08883);
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}

export const chroma = (a: Lab) => Math.sqrt(a[1] * a[1] + a[2] * a[2]);
/** How different two colours look (strong colours need a bigger step to look different). */
export const labDist = (a: Lab, b: Lab) => {
  const k = 1 + 0.02 * (chroma(a) + chroma(b));
  const l = a[0] - b[0];
  const p = (a[1] - b[1]) / k;
  const q = (a[2] - b[2]) / k;
  return Math.sqrt(l * l + p * p + q * q);
};
