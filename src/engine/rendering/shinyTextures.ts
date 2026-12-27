/**
 * Shiny textures: glitter fade, metal, rainbow, bronze, gems, holographic,
 * shimmer, cream, gloss and gold glitter.
 *
 * All artwork is made here in code. A texture is a colour base (made from the
 * paint's own colour, so every texture can be recoloured) with a repeating grain
 * tile on top. The grain is black and white light and shade, painted once
 * per texture with a fixed seed, so every frame and every export looks the same.
 */
import type { Paint, ShinyName } from '@/types/document';
import type { Rect } from '../bezier/cubic';
import { pictureToken } from '../animation/realBrushArt';

interface Shiny {
  label: string;
  /** Colour picked together with the texture. */
  color: string;
  /** Always the same colours, whatever the paint's colour is. */
  fixed?: boolean;
  /** Twinkles in the video, like the Glitter finish. */
  twinkles?: boolean;
}

export const SHINY: Record<ShinyName, Shiny> = {
  glitterfade: { label: 'Glitter fade', color: '#e62e96', twinkles: true },
  metal: { label: 'Metal', color: '#c9583a' },
  rainbow: { label: 'Rainbow', color: '#ff5a3c', fixed: true },
  bronze: { label: 'Bronze', color: '#6e4630' },
  gems: { label: 'Gems', color: '#a9a7a8', twinkles: true },
  holo: { label: 'Holographic', color: '#d99ac8', fixed: true, twinkles: true },
  shimmer: { label: 'Shimmer', color: '#ee7a68' },
  cream: { label: 'Cream', color: '#f28a90' },
  gloss: { label: 'Gloss', color: '#b80a0a' },
  gold: { label: 'Gold glitter', color: '#c4995a', twinkles: true },
};
export const SHINY_NAMES = Object.keys(SHINY) as ShinyName[];
export const isShiny = (t: string): t is ShinyName => Object.hasOwn(SHINY, t);
export const isShinyPaint = (p: Paint) => p.kind === 'texture' && isShiny(p.texture);

// ---------------------------------------------------------------- colours

type RGB = [number, number, number];
const rgbOf = (hex: string): RGB => {
  const n = parseInt(/^#?([0-9a-f]{6})$/i.exec(hex)?.[1] ?? '888888', 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};
const hexOf = (c: RGB) => `#${c.map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0')).join('')}`;
const mix = (a: RGB, b: RGB, t: number): RGB => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const WHITE: RGB = [255, 255, 255];
const BLACK: RGB = [12, 8, 12];

/** The colour turned around the colour wheel by `deg`, and made lighter by `light` (0..1). */
function turn(c: RGB, deg: number, light: number): RGB {
  const max = Math.max(...c);
  const d = max - Math.min(...c);
  if (d < 1) return mix(c, WHITE, light);
  const h = max === c[0] ? ((c[1] - c[2]) / d + 6) % 6 : max === c[1] ? (c[2] - c[0]) / d + 2 : (c[0] - c[1]) / d + 4;
  const s = d / max;
  const v = max + (255 - max) * light;
  const ch = (n: number) => {
    const k = (n + h + deg / 60 + 6) % 6;
    return v - v * s * Math.max(0, Math.min(k, 4 - k, 1));
  };
  return [ch(5), ch(3), ch(1)];
}

/** Gradient stops of the textures that change colour across the shape. */
function baseStops(name: ShinyName, color: string): { dir: string; stops: [number, RGB][] } | null {
  const c = rgbOf(color);
  if (name === 'glitterfade') return { dir: 'x1="0.1" y1="0" x2="0" y2="1"', stops: [[0, mix(c, WHITE, 0.74)], [0.45, mix(c, WHITE, 0.36)], [1, c]] };
  if (name === 'bronze') return { dir: 'x1="0.05" y1="0.1" x2="0.95" y2="0.9"', stops: [[0, mix(c, WHITE, 0.55)], [0.18, mix(c, WHITE, 0.4)], [0.55, c], [1, mix(c, BLACK, 0.78)]] };
  if (name === 'metal') {
    const mid = turn(c, 20, 0.08);
    const end = turn(c, 38, 0.75);
    return { dir: 'x1="0" y1="0.03" x2="1" y2="0"', stops: [[0, mix(c, WHITE, 0.22)], [0.12, mix(c, WHITE, 0.3)], [0.3, mix(c, BLACK, 0.12)], [0.5, mix(mid, WHITE, 0.16)], [0.68, mix(mid, BLACK, 0.12)], [0.86, mix(end, WHITE, 0.18)], [1, mix(end, BLACK, 0.12)]] };
  }
  return null;
}

// ---------------------------------------------------------------- grain

/** Pixels of one tile side. */
const N = 512;
/** Size of one tile in document units, at 100% grain. */
const TILE = 400;

const hash = (x: number, y: number, seed: number) => {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(seed, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1103515245);
  h = Math.imul(h ^ (h >>> 16), 2246822507);
  return ((h ^ (h >>> 15)) >>> 0) / 4294967296;
};
const wrap = (n: number, m: number) => ((n % m) + m) % m;
const smooth = (a: number, b: number, v: number) => {
  const t = Math.max(0, Math.min(1, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Soft noise 0..1 that repeats every tile: `fx` × `fy` cells (u, v in 0..1). */
function noise(u: number, v: number, fx: number, fy: number, seed: number): number {
  const x = u * fx;
  const y = v * fy;
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const s = smooth(0, 1, x - xi);
  const t = smooth(0, 1, y - yi);
  const x0 = wrap(xi, fx);
  const x1 = wrap(xi + 1, fx);
  const y0 = wrap(yi, fy);
  const y1 = wrap(yi + 1, fy);
  const a = hash(x0, y0, seed);
  const b = hash(x1, y0, seed);
  const c = hash(x0, y1, seed);
  const d = hash(x1, y1, seed);
  return a + (b - a) * s + (c - a) * t + (a - b - c + d) * s * t;
}

type Shade = Float32Array;

const each = (f: (u: number, v: number) => number): Shade => {
  const out = new Float32Array(N * N);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) out[y * N + x] = f(x / N, y / N);
  return out;
};

/** Light and shade (-1..1) of a bumpy surface lit from the top left. */
function lit(height: Shade, depth: number, gloss: number, power: number): Shade {
  const out = new Float32Array(N * N);
  for (let y = 0; y < N; y++) {
    const up = wrap(y - 1, N) * N;
    const down = wrap(y + 1, N) * N;
    for (let x = 0; x < N; x++) {
      const dx = (height[y * N + wrap(x + 1, N)] - height[y * N + wrap(x - 1, N)]) * depth;
      const dy = (height[down + x] - height[up + x]) * depth;
      const len = Math.sqrt(dx * dx + dy * dy + 1);
      const slope = (dx * 0.5 + dy * 0.75) / len;
      // Highlight where the surface leans towards the light.
      const spec = Math.max(0, (dx * 0.42 + dy * 0.6 + 0.68) / len) ** power;
      out[y * N + x] = slope * 0.6 + spec * gloss;
    }
  }
  return out;
}

/** Adds a soft round dot (and a four-point star when `ray` > 0), wrapping around the edges. */
function addSpark(s: Shade, cx: number, cy: number, r: number, ray: number, k: number) {
  const R = Math.ceil(Math.max(r * 2.2, ray));
  for (let j = -R; j <= R; j++)
    for (let i = -R; i <= R; i++) {
      const d = Math.hypot(i, j);
      let a = Math.exp(-((d / r) ** 2) * 1.6);
      if (ray) a = Math.max(a, Math.max(0, 1 - Math.abs(i) / ray) ** 2 * Math.exp(-j * j * 1.4), Math.max(0, 1 - Math.abs(j) / ray) ** 2 * Math.exp(-i * i * 1.4));
      const at = wrap(Math.floor(cy) + j, N) * N + wrap(Math.floor(cx) + i, N);
      s[at] += (1 - Math.min(1, Math.max(0, s[at]))) * a * k;
    }
}

function sparks(s: Shade, count: number, seed: number, r: [number, number], rays: number) {
  for (let i = 0; i < count; i++) {
    const big = hash(i, 3, seed);
    const rr = r[0] + (r[1] - r[0]) * big * big;
    addSpark(s, hash(i, 1, seed) * N, hash(i, 2, seed) * N, rr, big > 1 - rays ? rr * 4.5 : 0, 0.75 + 0.25 * hash(i, 4, seed));
  }
  return s;
}

/** Little pieces packed side by side: `f` gets the piece's random number, the place inside it, and how near its edge is. */
function pieces(cells: number, seed: number, f: (id: number, dx: number, dy: number, edge: number) => number): Shade {
  const px = new Float32Array(cells * cells);
  const py = new Float32Array(cells * cells);
  for (let y = 0; y < cells; y++)
    for (let x = 0; x < cells; x++) {
      px[y * cells + x] = 0.12 + 0.76 * hash(x, y, seed);
      py[y * cells + x] = 0.12 + 0.76 * hash(x, y, seed + 1);
    }
  return each((u, v) => {
    const x = u * cells;
    const y = v * cells;
    const xi = Math.floor(x);
    const yi = Math.floor(y);
    let d1 = 9;
    let d2 = 9;
    let bx = 0;
    let by = 0;
    let ddx = 0;
    let ddy = 0;
    for (let j = -1; j <= 1; j++)
      for (let i = -1; i <= 1; i++) {
        const cx = wrap(xi + i, cells);
        const cy = wrap(yi + j, cells);
        const dx = x - (xi + i + px[cy * cells + cx]);
        const dy = y - (yi + j + py[cy * cells + cx]);
        const d = dx * dx + dy * dy;
        if (d < d1) {
          d2 = d1;
          d1 = d;
          bx = cx;
          by = cy;
          ddx = dx;
          ddy = dy;
        } else if (d < d2) d2 = d;
      }
    return f(hash(bx, by, seed + 2), ddx, ddy, Math.sqrt(d2) - Math.sqrt(d1));
  });
}

/** Fine soft grain, like pressed powder or leather. */
const powder = (cells: number, depth: number, gloss: number, seed: number) => lit(each((u, v) => noise(u, v, cells, cells, seed) + 0.5 * noise(u, v, cells * 2, cells * 2, seed + 1)), depth, gloss, 14);

/** The light and shade of each texture: above 0 = white light, below 0 = dark. */
export function shinyShade(name: ShinyName): Shade {
  switch (name) {
    case 'glitterfade':
      return sparks(pieces(165, 11, (id, dx, dy) => (id - 0.4) * 0.5 + (dx + dy) * -0.18 + (id > 0.94 ? 0.4 : 0)), 230, 12, [1.3, 3.2], 0.14);
    case 'gold':
      return sparks(pieces(175, 21, (id, dx, dy) => (id - 0.5) * 0.95 + (dx + dy) * -0.25 + (id > 0.92 ? 0.35 : 0)), 150, 22, [1.2, 2.6], 0.12);
    case 'gems':
      return sparks(
        pieces(46, 31, (id, dx, dy, e) => {
          // A round cut stone: a bright spot, small flat faces around it, a soft dark gap between stones.
          const r = Math.hypot(dx, dy);
          const face = Math.floor(((Math.atan2(dy, dx) + Math.PI) / (Math.PI * 2)) * 6 + id * 6);
          const side = hash(face, Math.floor(id * 9999), 33) - 0.4;
          const spot = 1 - smooth(0.12, 0.24, Math.hypot(dx + 0.06, dy + 0.08));
          return (0.12 + side * 1.1 - (dx + dy) * 0.25) * (1 - spot) + spot * (0.6 + id * 0.4) - smooth(0.42, 0.7, r) * 0.35 - (1 - smooth(0, 0.16, e)) * 0.3;
        }),
        150,
        32,
        [1.8, 3.8],
        0.35,
      );
    case 'metal': {
      const p = powder(170, 0.8, 0.1, 41);
      const lines = each((u, v) => noise(u, v, 90, 4, 43) - 0.5);
      return p.map((s, i) => s * 0.8 + lines[i] * 0.12);
    }
    case 'bronze':
      return powder(150, 0.8, 0.1, 51).map((s) => s * 0.7);
    case 'rainbow':
      return powder(120, 0.6, 0.08, 61).map((s) => s * 0.6);
    case 'holo':
      return sparks(powder(150, 0.8, 0.2, 71).map((s) => s * 0.7), 110, 72, [1.5, 3], 0.4);
    case 'shimmer': {
      const h = each((u, v) => noise(u, v + u, 26, 44, 81) * 0.6 + 0.4 * noise(u, v + u, 70, 100, 82));
      const s = lit(h, 2.2, 0.16, 20);
      return sparks(s.map((a, i) => a * 0.5 + (hash(i, 5, 83) - 0.5) * 0.1), 330, 84, [0.8, 2], 0.05);
    }
    case 'cream': {
      // Long soft folds, like cream pushed with a finger.
      const h = each((u, v) => {
        const bend = Math.sin(u * Math.PI * 2 + 0.6) * 0.035 + (noise(u, v, 4, 5, 91) - 0.5) * 0.14 + (noise(u, v, 8, 11, 92) - 0.5) * 0.04;
        const p = (v + bend) * 15;
        const w = p - Math.floor(p);
        const row = wrap(Math.floor(p), 15);
        const fold = smooth(0, 0.6, w) * (1 - smooth(0.6, 1, w));
        return fold * (0.25 + 0.75 * noise(u, row / 15, 4, 15, 94)) + noise(u, v + bend, 5, 70, 93) * 0.16;
      });
      return lit(h, 8, 0.75, 40).map((s) => (s > 0 ? s * 0.85 : s * 0.38));
    }
    case 'gloss': {
      const h = each((u, v) => {
        const b = (noise(u, v, 5, 6, 101) - 0.5) * 0.08;
        return noise(u, v + b, 22, 50, 102) * 0.6 + noise(u, v + b, 50, 100, 103) * 0.4;
      });
      return sparks(lit(h, 6, 1, 90).map((a) => (a > 0.5 ? a : a * 0.42)), 90, 104, [0.9, 1.8], 0);
    }
  }
}

// ---------------------------------------------------------------- pictures

function picture(n: number, type: string, paint: (d: Uint8ClampedArray) => void): string {
  if (typeof document === 'undefined') return '';
  const c = document.createElement('canvas');
  c.width = c.height = n;
  const ctx = c.getContext('2d');
  if (!ctx) return '';
  const img = ctx.createImageData(n, n);
  paint(img.data);
  ctx.putImageData(img, 0, 0);
  return pictureToken(c.toDataURL(type, 0.86));
}

const made = new Map<string, string>();
const once = (key: string, make: () => string) => {
  let v = made.get(key);
  if (v === undefined) made.set(key, (v = make()));
  return v;
};

const grainPicture = (name: ShinyName) =>
  once(`g-${name}`, () =>
    picture(N, 'image/webp', (d) => {
      shinyShade(name).forEach((s, i) => {
        d[i * 4] = d[i * 4 + 1] = d[i * 4 + 2] = s > 0 ? 255 : 0;
        d[i * 4 + 3] = Math.min(1, Math.abs(s)) * 255;
      });
    }),
  );

const ring = (stops: RGB[], t: number) => {
  const p = wrap(t, 1) * stops.length;
  const i = Math.floor(p) % stops.length;
  return mix(stops[i], stops[(i + 1) % stops.length], p - Math.floor(p));
};

const RAINBOW: RGB[] = ['#ff7a1a', '#ff3355', '#ee1c8c', '#8a10b4', '#3a12b0', '#0b46d0', '#0a8fd0', '#06bfa4', '#8ed63a', '#ffd70a'].map(rgbOf);
/** Rainbow colours around a point, stretched over the shape. */
const rainbowPicture = () =>
  once('rainbow', () =>
    picture(256, 'image/jpeg', (d) => {
      for (let i = 0; i < 65536; i++) {
        const x = (i % 256) / 256 - 0.45;
        const y = Math.floor(i / 256) / 256 - 0.52;
        const r = Math.hypot(x, y);
        const c = mix(ring(RAINBOW, Math.atan2(x, -y) / (Math.PI * 2) + 0.06 * Math.sin(r * 5)), [150, 90, 130], 0.6 * (1 - smooth(0, 0.3, r)));
        d.set([c[0], c[1], c[2], 255], i * 4);
      }
    }),
  );

const HOLO: RGB[] = ['#e07fc6', '#c795dc', '#8fdcea', '#d6f6f4', '#e9b9a4', '#dc86a0'].map(rgbOf);
/** Soft bands of pastel light (repeats every tile). */
const holoPicture = () =>
  once('holo', () =>
    picture(256, 'image/jpeg', (d) => {
      for (let i = 0; i < 65536; i++) {
        const u = (i % 256) / 256;
        const v = Math.floor(i / 256) / 256;
        const w = noise(u, v, 4, 4, 75) * 1.1 + noise(u, v, 7, 7, 76) * 0.35;
        const c = mix(ring(HOLO, u + v * 2 + w), WHITE, 0.3 * smooth(0.55, 0.9, noise(u, v, 4, 4, 77)));
        d.set([c[0], c[1], c[2], 255], i * 4);
      }
    }),
  );

// ---------------------------------------------------------------- markup

const f = (n: number) => +n.toFixed(2);

/**
 * SVG pattern of a shiny texture. `box` is the shape's local box: colours that
 * change across the shape are fitted to it, while the grain keeps its own size.
 */
export function shinyMarkup(p: Extract<Paint, { kind: 'texture' }>, id: string, box?: Rect): string {
  const name = p.texture as ShinyName;
  const b = box ?? { minX: 0, minY: 0, maxX: 200, maxY: 200 };
  // A little wider than the shape, so its edge never touches the repeat.
  const x = b.minX - 2;
  const y = b.minY - 2;
  const w = Math.max(1, b.maxX - b.minX) + 4;
  const h = Math.max(1, b.maxY - b.minY) + 4;
  const size = f(TILE * Math.max(0.1, p.scale));
  const k = Math.max(0, Math.min(2, p.strength));
  const area = `x="${f(x)}" y="${f(y)}" width="${f(w)}" height="${f(h)}"`;
  const tile = (key: string, href: string, s: number) =>
    `<pattern id="${id}-${key}" patternUnits="userSpaceOnUse" width="${s}" height="${s}"><image href="${href}" width="${s}" height="${s}" preserveAspectRatio="none"/></pattern>`;

  let defs = '';
  let body = `<rect ${area} fill="${p.color}"/>`;
  const g = baseStops(name, p.color);
  if (g) {
    defs += `<linearGradient id="${id}-b" ${g.dir}>${g.stops.map(([o, c]) => `<stop offset="${o}" stop-color="${hexOf(c)}"/>`).join('')}</linearGradient>`;
    body += `<rect ${area} fill="url(#${id}-b)"/>`;
  }
  if (name === 'rainbow') {
    const href = rainbowPicture();
    if (href) body += `<image href="${href}" ${area} preserveAspectRatio="none"/>`;
  }
  if (name === 'holo') {
    const href = holoPicture();
    if (href) {
      defs += tile('h', href, size);
      body += `<rect ${area} fill="url(#${id}-h)"/>`;
    }
  }
  const grain = k > 0 ? grainPicture(name) : '';
  if (grain) {
    defs += tile('g', grain, size);
    for (let left = k; left > 0; left--) body += `<rect ${area} fill="url(#${id}-g)"${left < 1 ? ` opacity="${f(left)}"` : ''}/>`;
  }
  return `${defs}<pattern id="${id}" patternUnits="userSpaceOnUse" ${area} viewBox="${f(x)} ${f(y)} ${f(w)} ${f(h)}">${body}</pattern>`;
}
