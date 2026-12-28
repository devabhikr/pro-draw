/**
 * "Paint like a painter": turns a picture into a painting plan with colour only, no border lines
 * first. Big colour areas come first (a face before the hair around it), then smaller parts, then
 * shadows, eyes, lips, hair strands, and thin dark lines last. Every part has its brush strokes and
 * the moment each pixel gets its paint, so the video can show any time directly.
 *
 * The person only taps the eyes and lips (when the picture has a face); all else is found here.
 */
import type { Vec2 } from '@/types/document';
import { components, colourName } from '../trace/cartoon';
import type { TraceImage } from '../trace/trace';
import { chroma, close, grow, inside, lab, labDist, maskOf, nearest, parts, shrink, type Lab, type Mask, type Part, type Rgb } from './grid';
import { fillPart, hairStrokes, makeRouter, middleStrokes, naturalWay, orderStrokes, paintStrokes, type Pace, type Stroke } from './strokes';

/** Where the eyes and lips are, 0..1 of the picture. */
export interface FaceTaps {
  eyes: Vec2[];
  lips?: Vec2 | null;
}

export type PartKind = 'area' | 'hair' | 'detail' | 'shade' | 'eye' | 'iris' | 'lips' | 'strands' | 'lines';

export interface PaintPart {
  kind: PartKind;
  name: string;
  /** The paint on the brush. */
  colour: Rgb;
  /** Brush size (1 = a brush about 36 px wide on a picture 1365 px tall). */
  size: number;
  /** Pixels in the order they are painted, when (seconds into the part), their colour and cover (0..255). */
  px: Uint32Array;
  at: Float32Array;
  rgb: Uint8Array;
  cover: Uint8Array;
  /** Brush: rows of t, x, y, lift (0 = on the paper, 1 = high above it). */
  path: Float32Array;
  length: number;
  /** Degrees the brush leans (right is +), one per path row: away from other colours. */
  lean: Float32Array;
}

export interface PaintPlan {
  width: number;
  height: number;
  parts: PaintPart[];
}

const LEAN = [34, 14, -14, -34];

const median = (v: number[]) => (v.length ? v.sort((a, b) => a - b)[v.length >> 1] : 0);

interface Area {
  id: number;
  cluster: number;
  area: number;
  /** Half the width of its widest place. */
  half: number;
  px: Int32Array;
  /** The area this one is a shade of (-1: none). */
  base: number;
}

/** Groups the picture's colours (Lab, most common first). */
function findColours(L: Lab[], use: Mask): Lab[] {
  const bins = new Map<number, { n: number; s: Lab }>();
  let total = 0;
  for (let i = 0; i < L.length; i++) {
    if (!use[i]) continue;
    const c = L[i];
    const k = ((Math.round(c[0] / 4) + 64) << 16) | ((Math.round(c[1] / 5) + 64) << 8) | (Math.round(c[2] / 5) + 64);
    let b = bins.get(k);
    if (!b) bins.set(k, (b = { n: 0, s: [0, 0, 0] }));
    b.n++;
    b.s[0] += c[0];
    b.s[1] += c[1];
    b.s[2] += c[2];
    total++;
  }
  const list = [...bins.values()].map((b) => ({ n: b.n, c: b.s.map((v) => v / b.n) as Lab })).sort((a, b) => b.n - a.n);
  for (let reach = 9; ; reach *= 1.25) {
    const out: { n: number; c: Lab }[] = [];
    for (const b of list) {
      const near = out.find((o) => labDist(o.c, b.c) < (b.c[0] < 25 && o.c[0] < 25 ? reach * 0.72 : reach));
      if (near) near.n += b.n;
      else out.push({ n: b.n, c: b.c });
    }
    const keep = out.filter((o) => o.n > total * 0.0012);
    if (keep.length <= 14) return keep.length ? keep.map((o) => o.c) : [[100, 0, 0]];
  }
}

/** Convex shape around points. */
function hull(p: Vec2[]): Vec2[] {
  const s = [...p].sort((a, b) => a.x - b.x || a.y - b.y);
  const turn = (o: Vec2, a: Vec2, b: Vec2) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
  const half = (v: Vec2[]) => {
    const h: Vec2[] = [];
    for (const q of v) {
      while (h.length > 1 && turn(h[h.length - 2], h[h.length - 1], q) <= 0) h.pop();
      h.push(q);
    }
    return h.slice(0, -1);
  };
  return [...half(s), ...half(s.reverse())];
}

const inHull = (h: Vec2[], x: number, y: number) => h.every((a, i) => {
  const b = h[(i + 1) % h.length];
  return (b.x - a.x) * (y - a.y) - (b.y - a.y) * (x - a.x) >= 0;
});

export function planPainting(img: TraceImage, taps: FaceTaps = { eyes: [] }, onProgress?: (f: number) => void): PaintPlan {
  const { width: W, height: H } = img;
  const N = W * H;
  const side = Math.max(W, H);
  /** Sizes below are for a picture 1365 px tall. */
  const u = side / 1365;
  // See-through parts are paper.
  const P = new Uint8Array(N * 3);
  for (let i = 0; i < N; i++) {
    const a = img.data[i * 4 + 3] / 255;
    for (let c = 0; c < 3; c++) P[i * 3 + c] = Math.round(img.data[i * 4 + c] * a + 255 * (1 - a));
  }
  const hi = new Uint8Array(N);
  const lo = new Uint8Array(N);
  for (let i = 0; i < N; i++) {
    hi[i] = Math.max(P[i * 3], P[i * 3 + 1], P[i * 3 + 2]);
    lo[i] = Math.min(P[i * 3], P[i * 3 + 1], P[i * 3 + 2]);
  }
  const eyesAt = taps.eyes.map((p) => ({ x: p.x * W, y: p.y * H }));
  const eyeGap = eyesAt.length > 1 ? Math.hypot(eyesAt[0].x - eyesAt[1].x, eyesAt[0].y - eyesAt[1].y) : side * 0.17;

  // ---- dark lines and dark areas
  const dark = new Uint8Array(N);
  for (let i = 0; i < N; i++) dark[i] = hi[i] < 80 && hi[i] - lo[i] < 46 ? 1 : 0;
  const core = shrink(dark, W, H, 7 * u);
  const solid = grow(core, W, H, 12 * u);
  for (let i = 0; i < N; i++) if (!dark[i]) solid[i] = 0;
  // By the eyes, thick dark strokes are eyebrows and lashes, also when they touch the hair.
  if (eyesAt.length) {
    const thick = grow(shrink(dark, W, H, 19 * u), W, H, 21 * u);
    for (let i = 0; i < N; i++) if (solid[i] && !thick[i] && eyesAt.some((e) => Math.hypot((i % W) - e.x, ((i / W) | 0) - e.y) < eyeGap * 0.5)) solid[i] = 0;
  }
  const line = new Uint8Array(N);
  for (let i = 0; i < N; i++) line[i] = hi[i] < 112 && hi[i] - lo[i] < 70 && !solid[i] && P[i * 3 + 2] - P[i * 3] < 16 ? 1 : 0;
  // Only thin things are lines: a wide dim part is an area.
  {
    const wide = grow(shrink(line, W, H, 9 * u), W, H, 11 * u);
    for (let i = 0; i < N; i++) if (wide[i] && !(dark[i] && eyesAt.some((e) => Math.hypot((i % W) - e.x, ((i / W) | 0) - e.y) < eyeGap * 0.5))) line[i] = 0;
  }
  // A solid part's soft edge is not a line.
  for (const p of parts(line, W, H)) {
    let deep = 0;
    for (const i of p.px) if (hi[i] < 60) deep++;
    if (p.area < 14 * u * u || deep < p.area * 0.15) for (const i of p.px) line[i] = 0;
  }
  // Soft creases on the face (under the eyes, beside the nose) are lines too.
  if (eyesAt.length) {
    const c = { x: eyesAt.reduce((s, p) => s + p.x, 0) / eyesAt.length, y: eyesAt.reduce((s, p) => s + p.y, 0) / eyesAt.length + eyeGap * 0.45 };
    const R = eyeGap * 1.35;
    const k = Math.max(3, Math.round(6 * u));
    const x0 = Math.max(k * 2, Math.floor(c.x - R));
    const x1 = Math.min(W - 1 - k * 2, Math.ceil(c.x + R));
    const y0 = Math.max(k * 2, Math.floor(c.y - R));
    const y1 = Math.min(H - 1 - k * 2, Math.ceil(c.y + R));
    if (x1 > x0 && y1 > y0) {
      const w = x1 - x0 + 1 + k * 2;
      const h = y1 - y0 + 1 + k * 2;
      const pass = (src: Uint8Array, max: boolean) => {
        const mid = new Uint8Array(w * h);
        const out = new Uint8Array(w * h);
        const pick = max ? Math.max : Math.min;
        for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let v = src[y * w + x]; for (let d = -k; d <= k; d++) if (x + d >= 0 && x + d < w) v = pick(v, src[y * w + x + d]); mid[y * w + x] = v; }
        for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let v = mid[y * w + x]; for (let d = -k; d <= k; d++) if (y + d >= 0 && y + d < h) v = pick(v, mid[(y + d) * w + x]); out[y * w + x] = v; }
        return out;
      };
      const g = new Uint8Array(w * h);
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) g[y * w + x] = hi[(y + y0 - k) * W + x + x0 - k];
      const shut = pass(pass(g, true), false);
      for (let y = y0; y <= y1; y++)
        for (let x = x0; x <= x1; x++) {
          const i = y * W + x;
          if (solid[i] || Math.hypot(x - c.x, y - c.y) > R || P[i * 3] - P[i * 3 + 1] > 100) continue;
          if (shut[(y - y0 + k) * w + x - x0 + k] - hi[i] > 22) line[i] = 1;
        }
    }
  }
  onProgress?.(0.1);

  // ---- the picture without its lines: each line is filled with the colours beside it
  const bad = grow(line, W, H, 2.6 * u);
  const good = new Uint8Array(N);
  for (let i = 0; i < N; i++) good[i] = bad[i] ? 0 : 1;
  const fill = nearest(good, W, H).index;
  const C = new Uint8Array(N * 3);
  for (let i = 0; i < N; i++) {
    const j = fill[i] < 0 ? i : fill[i];
    C[i * 3] = P[j * 3];
    C[i * 3 + 1] = P[j * 3 + 1];
    C[i * 3 + 2] = P[j * 3 + 2];
  }
  const L: Lab[] = new Array(N);
  for (let i = 0; i < N; i++) L[i] = lab(C[i * 3], C[i * 3 + 1], C[i * 3 + 2]);

  // ---- eyes and lips from the taps
  interface Eye {
    zone: Mask;
    iris: Mask;
    at: Vec2;
    r: number;
  }
  const eyes: Eye[] = [];
  const face = new Uint8Array(N);
  const reach = eyeGap * 0.28;
  for (const e of eyesAt) {
    const white = new Uint8Array(N);
    const box = (r: number, f: (i: number, x: number, y: number) => void) => {
      for (let y = Math.max(0, Math.floor(e.y - r)); y <= Math.min(H - 1, e.y + r); y++) for (let x = Math.max(0, Math.floor(e.x - r)); x <= Math.min(W - 1, e.x + r); x++) if (Math.hypot(x - e.x, y - e.y) <= r) f(y * W + x, x, y);
    };
    const light: number[] = [];
    box(reach * 0.8, (i) => void (hi[i] - lo[i] < 42 && light.push(lo[i])));
    light.sort((a, b) => a - b);
    const least = Math.max(105, Math.min(188, (light[Math.floor(light.length * 0.95)] ?? 0) * 0.8));
    box(reach * 1.4, (i) => {
      if (lo[i] > least && hi[i] - lo[i] < 42) white[i] = 1;
    });
    const pts: Vec2[] = [];
    for (const p of parts(white, W, H, 8 * u * u)) {
      let far = false;
      for (const i of p.px) if (Math.hypot((i % W) - e.x, ((i / W) | 0) - e.y) > reach * 1.3) far = true;
      if (!far) for (const i of p.px) pts.push({ x: i % W, y: (i / W) | 0 });
    }
    const h = pts.length > 60 * u * u ? hull(pts) : [];
    const zone = new Uint8Array(N);
    if (h.length > 2) box(reach * 1.4, (i, x, y) => void (inHull(h, x, y) && (zone[i] = 1)));
    // The dark round part: the biggest dark blob by the tap.
    const blob = new Uint8Array(N);
    box(reach, (i) => void (hi[i] < 120 && (h.length ? zone[i] : !solid[i]) && (blob[i] = 1)));
    const kern = parts(shrink(blob, W, H, 2.5 * u), W, H)[0];
    let at = { x: e.x, y: e.y };
    let r = 0;
    if (kern) {
      at = { x: kern.x, y: kern.y };
      r = Math.sqrt(kern.area / Math.PI) + 3.5 * u;
    }
    const iris = new Uint8Array(N);
    if (r) box(reach * 1.4, (i, x, y) => void (Math.hypot(x - at.x, y - at.y) <= r && (!h.length || zone[i]) && (iris[i] = 1)));
    const near = new Uint8Array(N);
    for (let i = 0; i < N; i++) if (zone[i] || iris[i]) near[i] = 1;
    const wider = grow(near, W, H, 4 * u);
    for (let i = 0; i < N; i++) if (wider[i]) face[i] = 1;
    if (r || h.length) eyes.push({ zone, iris, at, r });
  }
  let lips: Mask | null = null;
  if (taps.lips) {
    const t = { x: taps.lips.x * W, y: taps.lips.y * H };
    // The tap may land on the line between the lips; the reddest colour close by is the lip.
    let best = -1;
    for (let y = Math.max(0, Math.floor(t.y - 12 * u)); y <= Math.min(H - 1, t.y + 12 * u); y++)
      for (let x = Math.max(0, Math.floor(t.x - 12 * u)); x <= Math.min(W - 1, t.x + 12 * u); x++) if (best < 0 || L[y * W + x][1] > L[best][1]) best = y * W + x;
    const far = eyeGap * 0.75;
    const like = new Uint8Array(N);
    for (let y = Math.max(0, Math.floor(t.y - far)); y <= Math.min(H - 1, t.y + far); y++)
      for (let x = Math.max(0, Math.floor(t.x - far)); x <= Math.min(W - 1, t.x + far); x++) {
        const c = L[y * W + x];
        const b = L[best];
        if (Math.hypot(c[1] - b[1], c[2] - b[2]) < 24 && Math.abs(c[0] - b[0]) < 26) like[y * W + x] = 1;
      }
    const all = parts(close(like, W, H, 4 * u), W, H);
    const mine = all.find((p) => p.px.includes(best));
    if (mine && mine.area < eyeGap * eyeGap * 0.8) {
      lips = maskOf(mine.px, N);
      const near = grow(lips, W, H, 5 * u);
      for (let i = 0; i < N; i++) if (near[i]) face[i] = 1;
    }
  }
  onProgress?.(0.2);

  // ---- colour areas
  const calm = new Uint8Array(N);
  for (let y = 1; y < H - 1; y++)
    for (let x = 1; x < W - 1; x++) {
      const i = y * W + x;
      calm[i] = !face[i] && labDist(L[i - 1], L[i + 1]) < 5 && labDist(L[i - W], L[i + W]) < 5 ? 1 : 0;
    }
  const colours = findColours(L, calm);
  const isPaper = colours.map((c) => c[0] > 93 && chroma(c) < 7);
  const kind = new Int16Array(N);
  for (let i = 0; i < N; i++) {
    let b = 0;
    let bd = Infinity;
    for (let c = 0; c < colours.length; c++) {
      const d = labDist(colours[c], L[i]);
      if (d < bd) (bd = d), (b = c);
    }
    kind[i] = b;
  }
  // Slivers (soft edges between two colours) and crumbs join the area beside them; so do the eyes and lips.
  for (let pass = 0; pass < 2; pass++) {
    const edge = new Uint8Array(N);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = y * W + x; if ((x && kind[i - 1] !== kind[i]) || (x < W - 1 && kind[i + 1] !== kind[i]) || (y && kind[i - W] !== kind[i]) || (y < H - 1 && kind[i + W] !== kind[i])) edge[i] = 1; }
    const deep = nearest(edge, W, H).dist;
    const cc = components(kind, W, H, false, () => true);
    const half = new Float32Array(cc.sizes.length);
    for (let i = 0; i < N; i++) if (deep[i] + 1 > half[cc.label[i]]) half[cc.label[i]] = deep[i] + 1;
    const keep = new Uint8Array(N);
    for (let i = 0; i < N; i++) keep[i] = !face[i] && cc.sizes[cc.label[i]] > 45 * u * u && half[cc.label[i]] > Math.max(1.5, 2.4 * u) ? 1 : 0;
    const to = nearest(keep, W, H).index;
    for (let i = 0; i < N; i++) if (!keep[i] && to[i] >= 0) kind[i] = kind[to[i]];
  }
  const cc = components(kind, W, H, false, () => true);
  const areas: Area[] = cc.sizes.map((n, id) => ({ id, cluster: cc.values[id], area: n, half: 0, px: new Int32Array(n), base: -1 }));
  {
    const fillTo = new Int32Array(areas.length);
    const edge = new Uint8Array(N);
    for (let i = 0; i < N; i++) {
      const a = cc.label[i];
      areas[a].px[fillTo[a]++] = i;
      const x = i % W;
      if ((x < W - 1 && cc.label[i + 1] !== a) || (i + W < N && cc.label[i + W] !== a) || (x && cc.label[i - 1] !== a) || (i >= W && cc.label[i - W] !== a)) edge[i] = 1;
    }
    const deep = nearest(edge, W, H).dist;
    for (let i = 0; i < N; i++) areas[cc.label[i]].half = Math.max(areas[cc.label[i]].half, Math.min(deep[i], side) + 1);
  }
  const touch = areas.map(() => new Map<number, number>());
  for (let i = 0; i < N; i++)
    for (const j of [(i % W) + 1 < W ? i + 1 : -1, i + W]) {
      if (j < 0 || j >= N || cc.label[i] === cc.label[j]) continue;
      const a = cc.label[i];
      const b = cc.label[j];
      touch[a].set(b, (touch[a].get(b) ?? 0) + 1);
      touch[b].set(a, (touch[b].get(a) ?? 0) + 1);
    }
  // A shade: a smaller area beside a bigger one with nearly the same colour, lighter or darker.
  const inky = (a: Area) => colours[a.cluster][0] < 29 && chroma(colours[a.cluster]) < 14;
  const shadeOf = (a: Area, b: Area) => {
    const ca = colours[a.cluster];
    const cb = colours[b.cluster];
    if (isPaper[a.cluster] || isPaper[b.cluster]) return false;
    if (inky(a) && inky(b)) return cb[0] > ca[0] ? b.area > a.area * 0.4 : b.area > a.area * 2.5;
    if (b.area < a.area * 2.5 || labDist(ca, cb) > 38 || Math.abs(ca[0] - cb[0]) > 32) return false;
    if (chroma(ca) < 9 && chroma(cb) < 9) return ca[0] > 22 && cb[0] > 22;
    if (chroma(ca) < 9 || chroma(cb) < 9) return false;
    let h = Math.abs(Math.atan2(ca[2], ca[1]) - Math.atan2(cb[2], cb[1]));
    if (h > Math.PI) h = 2 * Math.PI - h;
    return h < 0.5;
  };
  for (const a of [...areas].sort((p, q) => p.area - q.area)) {
    let sum = 0;
    let best = -1;
    let most = 0;
    for (const [b, n] of touch[a.id]) {
      sum += n;
      if (areas[b].base !== a.id && shadeOf(a, areas[b]) && n > most) (most = n), (best = b);
    }
    if (best >= 0 && most > sum * 0.2) a.base = best;
  }
  // Dark hair with black strands is one part: the strands cut it into many pieces, so join them again.
  {
    const ink = new Uint8Array(N);
    for (const a of areas) if (inky(a)) for (const i of a.px) ink[i] = 1;
    for (const p of parts(ink, W, H, 200)) {
      const share = new Map<number, number>();
      const ids = new Set<number>();
      for (const i of p.px) {
        ids.add(cc.label[i]);
        share.set(kind[i], (share.get(kind[i]) ?? 0) + 1);
      }
      if (ids.size < 2) continue;
      // Two wide dark parts side by side (dark hair on a dark wall) stay two parts.
      const wide = [...ids].filter((id) => areas[id].half > 50 * u);
      if (new Set(wide.map((id) => areas[id].cluster)).size > 1) {
        for (const id of ids) {
          areas[id].base = -1;
          if (wide.includes(id)) continue;
          const by = wide.map((w) => ({ w, n: touch[id].get(w) ?? 0 })).sort((a, b) => b.n - a.n)[0];
          if (by.n) areas[id].base = by.w;
        }
        continue;
      }
      const main = [...share].filter(([, n]) => n > p.area * 0.25).sort((a, b) => colours[b[0]][0] - colours[a[0]][0])[0]?.[0];
      if (main === undefined) continue;
      const root = [...ids].filter((id) => areas[id].cluster === main).sort((a, b) => areas[b].area - areas[a].area)[0];
      for (const id of ids) areas[id].base = id === root ? -1 : root;
    }
  }
  /** Skin with many tones (soft light and shadow): painted flat first, then darker and darker layers. */
  let skinRoot = -1;
  let manyTones = false;
  // Skin: with the eyes known, all skin tones that hang together are one part, light and shadow come later.
  if (eyes.length) {
    const mid = { x: eyes.reduce((t, e) => t + e.at.x, 0) / eyes.length, y: eyes.reduce((t, e) => t + e.at.y, 0) / eyes.length };
    const warm = (c: Lab) => chroma(c) > 7 && c[0] > 12 && !isPaper[colours.indexOf(c)];
    const near = new Map<number, number>();
    for (let y = Math.max(0, Math.floor(mid.y - eyeGap * 0.6)); y <= Math.min(H - 1, mid.y + eyeGap * 1.1); y++)
      for (let x = Math.max(0, Math.floor(mid.x - eyeGap * 0.8)); x <= Math.min(W - 1, mid.x + eyeGap * 0.8); x++) {
        const i = y * W + x;
        if (!face[i] && warm(colours[kind[i]])) near.set(kind[i], (near.get(kind[i]) ?? 0) + 1);
      }
    const main = [...near].sort((a, b) => b[1] - a[1])[0]?.[0];
    if (main !== undefined) {
      const m = colours[main];
      const skinTone = (c: Lab) => {
        if (!warm(c) || chroma(c) > chroma(m) * 1.7 + 6) return false;
        const h = Math.abs(Math.atan2(c[2], c[1]) - Math.atan2(m[2], m[1]));
        return Math.min(h, 2 * Math.PI - h) < 0.55;
      };
      const tone = colours.map(skinTone);
      const mine = new Set<number>();
      const todo: number[] = [];
      for (const a of areas) {
        if (!tone[a.cluster]) continue;
        const k = a.px[a.px.length >> 1];
        // Also skin with a beard all around it.
        if (Math.hypot((k % W) - mid.x, ((k / W) | 0) - mid.y - eyeGap * 0.4) < eyeGap * 1.2) mine.add(a.id), todo.push(a.id);
      }
      while (todo.length) for (const [b, n] of touch[todo.pop()!]) if (n > 5 && !mine.has(b) && tone[areas[b].cluster]) mine.add(b), todo.push(b);
      const root = [...mine].filter((id) => areas[id].cluster === main).sort((a, b) => areas[b].area - areas[a].area)[0];
      if (root !== undefined) {
        for (const id of mine) areas[id].base = id === root ? -1 : root;
        const tones = new Map<number, number>();
        let all = 0;
        for (const id of mine) (all += areas[id].area), tones.set(areas[id].cluster, (tones.get(areas[id].cluster) ?? 0) + areas[id].area);
        skinRoot = root;
        manyTones = [...tones.values()].filter((n) => n > all * 0.015).length >= 5;
      }
    }
  }
  const rootOf = (id: number) => {
    let r = id;
    for (let k = 0; areas[r].base >= 0 && k < 50; k++) r = areas[r].base;
    return r;
  };
  onProgress?.(0.35);

  // ---- big areas, with what lies on them
  interface Big {
    root: number;
    mask: Mask;
    /** Its own pixels (without what lies on it). */
    area: number;
    depth: number;
    face: number;
  }
  const whole = new Map<number, number[]>();
  for (const a of areas) if (!isPaper[a.cluster]) (whole.get(rootOf(a.id)) ?? whole.set(rootOf(a.id), []).get(rootOf(a.id))!).push(a.id);
  const bigs: Big[] = [];
  const small: Area[] = [];
  for (const [root, ids] of whole) {
    const area = ids.reduce((s, id) => s + areas[id].area, 0);
    if (!(area > N * 0.012 && areas[root].half > 12 * u) && !(area > N * 0.0025 && areas[root].half > 24 * u)) {
      small.push(areas[root]);
      continue;
    }
    const mask = new Uint8Array(N);
    for (const id of ids) for (const i of areas[id].px) mask[i] = 1;
    // Holes: other parts on top are painted over it later, so paint under them. White gaps stay paper.
    const off = new Uint8Array(N);
    for (let i = 0; i < N; i++) off[i] = mask[i] ? 0 : 1;
    for (const h of parts(off, W, H)) {
      if (h.x0 === 0 || h.y0 === 0 || h.x1 === W - 1 || h.y1 === H - 1 || h.area > area * 0.6) continue;
      let paper = 0;
      for (const i of h.px) if (isPaper[kind[i]] && !face[i]) paper++;
      if (paper > h.area * 0.5) continue;
      if (manyTones && root !== skinRoot) {
        // Skin and lips inside a beard: the beard goes around them.
        let skin = 0;
        for (const i of h.px) if (lips?.[i] || rootOf(cc.label[i]) === skinRoot) skin++;
        if (skin > h.area * 0.3) continue;
      }
      for (const i of h.px) mask[i] = 1;
    }
    if (manyTones && lips && root !== skinRoot) for (let i = 0; i < N; i++) if (lips[i]) mask[i] = 0;
    bigs.push({ root, mask, area, depth: 0, face: 0 });
  }
  for (const b of bigs) {
    for (const o of bigs) if (o !== b && o.mask[areas[b.root].px[areas[b.root].px.length >> 1]] && o.area > b.area) b.depth++;
    for (const e of eyes) if (b.mask[Math.round(e.at.y) * W + Math.round(e.at.x)]) b.face++;
  }
  // The face is the smallest area with both eyes on it (not a background behind the head).
  const top = Math.max(0, ...bigs.map((b) => b.face));
  const faceArea = top ? bigs.filter((b) => b.face === top).sort((a, b) => a.area - b.area)[0] : null;
  // Under the eyes and eyebrows there is skin, also where they touch the hair.
  if (faceArea) {
    const shut = close(faceArea.mask, W, H, 45 * u);
    for (const b of bigs) if (b !== faceArea) for (let i = 0; i < N; i++) if (b.mask[i] && !faceArea.mask[i]) shut[i] = 0;
    for (let i = 0; i < N; i++) if (shut[i] && (face[i] || line[i] || bad[i] || !isPaper[kind[i]])) faceArea.mask[i] = 1;
  }
  const toned = manyTones && faceArea?.root === skinRoot ? faceArea : null;
  let beard: Big | null = null;
  if (toned) {
    const mid = { x: eyes.reduce((t, e) => t + e.at.x, 0) / eyes.length, y: eyes.reduce((t, e) => t + e.at.y, 0) / eyes.length };
    // Loose bits of skin colour far from the face (light on the hair) are not painted with the face.
    const pieces = parts(toned.mask, W, H);
    for (const p of pieces.slice(1)) if (p.area < pieces[0].area * 0.03 && Math.hypot(p.x - mid.x, p.y - mid.y - eyeGap * 0.6) > eyeGap * 0.8) for (const i of p.px) toned.mask[i] = 0;
    // A beard grows on skin: the face is painted whole, and the beard on top of it.
    for (const b of bigs) {
      if (b === toned || !inky(areas[b.root]) || b.area > toned.area) continue;
      let n = 0;
      let sx = 0;
      let sy = 0;
      for (let i = 0; i < N; i++) if (b.mask[i]) n++, (sx += i % W), (sy += (i / W) | 0);
      if (Math.hypot(sx / n - mid.x, sy / n - mid.y - eyeGap * 1.4) < eyeGap * 0.7) beard = b;
    }
    if (beard) {
      const { mask } = beard;
      for (let i = 0; i < N; i++) if (mask[i]) toned.mask[i] = 1;
      const shut = close(toned.mask, W, H, 20 * u);
      for (const b of bigs) if (b !== toned && b !== beard) for (let i = 0; i < N; i++) if (b.mask[i]) shut[i] = 0;
      for (let i = 0; i < N; i++) if (shut[i] && !isPaper[kind[i]]) toned.mask[i] = 1;
    }
  }
  // Crumbs and soft edges beside a big area get its colour first, so no white shows between two parts.
  {
    const taken = new Uint8Array(N);
    const who = new Int16Array(N).fill(-1);
    bigs.forEach((b, k) => { for (let i = 0; i < N; i++) if (b.mask[i]) (taken[i] = 1), (who[i] = k); });
    const to = nearest(taken, W, H);
    for (let i = 0; i < N; i++) if (!taken[i] && to.dist[i] < 7 * u && !isPaper[kind[i]]) bigs[who[to.index[i]]].mask[i] = 1;
  }
  const order: Big[] = [];
  {
    const left = bigs.slice().sort((a, b) => a.depth - b.depth || (b === faceArea ? 1 : 0) - (a === faceArea ? 1 : 0) || b.area - a.area);
    if (faceArea && faceArea.depth > 0) {
      // Only what is under the face goes before it.
      const at = areas[faceArea.root].px[areas[faceArea.root].px.length >> 1];
      const key = (b: Big) => (b === faceArea ? 1 : b.mask[at] && b.depth < faceArea.depth ? 0 : 2);
      left.sort((a, b) => key(a) - key(b) || a.depth - b.depth || b.area - a.area);
    }
    // Areas with the same colour one after the other, so the brush goes to the paint less often.
    while (left.length) {
      const b = left.shift()!;
      order.push(b);
      for (let i = 0; i < left.length; ) if ((left[i].depth === b.depth || b === faceArea) && areas[left[i].root].cluster === areas[b.root].cluster) order.push(left.splice(i, 1)[0]);
      else i++;
    }
  }

  // ---- parts of the plan
  const out: PaintPart[] = [];
  const painted = new Uint8Array(N); // what other colours already cover (for the lean of the brush)
  const colourOf = (px: ArrayLike<number>, src: Uint8Array): Rgb => {
    const step = Math.max(1, Math.floor(px.length / 4000));
    const v: number[][] = [[], [], []];
    for (let k = 0; k < px.length; k += step) for (let c = 0; c < 3; c++) v[c].push(src[px[k] * 3 + c]);
    return [median(v[0]), median(v[1]), median(v[2])];
  };
  const pace = (paint: number, move: number, minPaint: number, minMove: number): Pace => ({ paint: paint * u, move: move * u, minPaint, minMove });
  const add = (kindOf: PartKind, name: string, mask: Mask, strokes: Stroke[], pc: Pace, size: number, colour: Rgb, colourAt: (i: number, c: number) => number, region: Mask | null, soft: boolean) => {
    if (!strokes.length) return;
    // One pixel over the edge at half cover keeps the edge soft.
    const body = soft ? grow(mask, W, H, 1) : mask;
    const { time, path, length: full } = paintStrokes(strokes, body, W, H, pc, region ? makeRouter(region, W, H) : null);
    // A part with very many strokes goes faster, so one part never takes most of the video.
    const most = kindOf === 'hair' ? 24 : 11;
    const length = full > most ? most + (full - most) * 0.3 : full;
    for (let i = 0; i < N; i++) if (body[i]) time[i] *= length / full;
    for (let r = 0; r < path.length; r += 4) path[r] *= length / full;
    const list: number[] = [];
    for (let i = 0; i < N; i++) {
      if (!body[i]) continue;
      list.push(i);
      // A slightly rough brush edge.
      const x = i % W;
      const y = (i / W) | 0;
      time[i] = Math.max(0, time[i] + (Math.sin(x * 0.31 + Math.sin(y * 0.23) * 2.1) + Math.sin(y * 0.37 + Math.sin(x * 0.19) * 1.7)) * 0.004);
    }
    const px = Uint32Array.from(list).sort((a, b) => time[a] - time[b]);
    const rgb = new Uint8Array(px.length * 3);
    const cover = new Uint8Array(px.length);
    const at = new Float32Array(px.length);
    for (let k = 0; k < px.length; k++) {
      const i = px[k];
      at[k] = Math.min(time[i], length - 0.05);
      cover[k] = mask[i] ? 255 : 120;
      for (let c = 0; c < 3; c++) rgb[k * 3 + c] = colourAt(i, c);
    }
    // Lean the brush so its hair stays off other colours (only for the big areas).
    const n = path.length / 4;
    const want = new Float32Array(n).fill(LEAN[0]);
    if (region && kindOf !== 'strands')
      for (let r = 0; r < n; r++) {
        let best = -1;
        for (const a of LEAN) {
          const s = Math.sin((a * Math.PI) / 180);
          const c = Math.cos((a * Math.PI) / 180);
          let ok = a === LEAN[0] ? 0.6 : 0;
          for (let k = 0; k < 8; k++) {
            const d = (k / 7) * 118 * size * u;
            const x = Math.round(path[r * 4 + 1] + s * d);
            const y = Math.round(path[r * 4 + 2] - c * d);
            if (x < 0 || y < 0 || x >= W || y >= H || region[y * W + x] || !painted[y * W + x]) ok++;
          }
          if (ok > best) (best = ok), (want[r] = a);
        }
      }
    // Turn the brush slowly: at most 160 degrees a second.
    const lean = want.slice();
    for (let r = 1; r < n; r++) {
      const most = 160 * Math.max(0, path[r * 4] - path[r * 4 - 4]);
      lean[r] = lean[r - 1] + Math.max(-most, Math.min(most, want[r] - lean[r - 1]));
    }
    out.push({ kind: kindOf, name, colour, size, px, at, rgb, cover, path: Float32Array.from(path), length, lean });
    if (kindOf === 'area' || kindOf === 'hair') for (let i = 0; i < N; i++) if (mask[i]) painted[i] = 1;
  };
  const picture = (i: number, c: number) => P[i * 3 + c];
  const cleanAt = (i: number, c: number) => C[i * 3 + c];
  const hex = (c: Rgb) => `#${c.map((v) => v.toString(16).padStart(2, '0')).join('')}`;
  const R = 46 * u;
  const calmAway = inside(good, W, H);

  // Hair: the area that touches the face the most and starts above the eyes.
  let hair: Big | null = null;
  if (faceArea) {
    const around = grow(faceArea.mask, W, H, 3);
    const eyeY = eyes.reduce((s, e) => s + e.at.y, 0) / eyes.length;
    let most = side * 0.25;
    for (const b of bigs) {
      if (b === faceArea || b.depth < faceArea.depth) continue;
      let t = 0;
      let high = H;
      for (let i = 0; i < N; i++) if (b.mask[i] && !faceArea.mask[i]) {
        if (around[i]) t++;
        if (i / W < high) high = i / W;
      }
      // It must go around the head: above the eyes, and over the face's own top.
      if (t > most && high < eyeY - eyeGap * 0.5) (most = t), (hair = b);
    }
  }

  order.forEach((b, nth) => {
    const own = kind;
    const main = areas[b.root].cluster;
    const flat = colourOf(areas[b.root].px, C);
    const colourAt = b === toned ? (_: number, c: number) => flat[c] : (i: number, c: number) => (own[i] === main && b.mask[i] && calmAway[i] > 1.5 && !face[i] ? C[i * 3 + c] : flat[c]);
    let strokes: Stroke[] | null = null;
    if (b === hair && faceArea) strokes = pullHair(b.mask, faceArea.mask);
    const isHair = !!strokes;
    if (!strokes) {
      // A big brush for big areas, a smaller one for small areas.
      const half = areas[b.root].half;
      const r = Math.max(14 * u, Math.min(R, half * 0.62));
      strokes = parts(b.mask, W, H, 20 * u * u).flatMap((p) => fillPart(p, W, r));
      strokes = strokes.length > 400 ? strokes.slice(0, 400) : strokes;
    }
    const wide = Math.max(...strokes.map((s) => s.r[s.r.length >> 1]));
    add(isHair ? 'hair' : 'area', b === faceArea ? 'face' : isHair ? 'hair' : colourName(hex(flat)), b.mask, strokes, isHair ? pace(1150, 2600, 0.12, 0.16) : pace(1050, 1600, 0.12, 0.16), isHair ? 2.1 : Math.max(0.8, Math.min(2.1, wide / (22 * u))), flat, colourAt, b.mask, true);
    onProgress?.(0.35 + (0.35 * (nth + 1)) / order.length);
  });

  function pullHair(mask: Mask, skin: Mask): Stroke[] | null {
    // The parting: the top of the face's own colour, and the thin line of it going up into the hair.
    let rootAt = -1;
    for (let i = 0; i < N && rootAt < 0; i++) if (skin[i] && !(mask[i])) rootAt = i;
    if (rootAt < 0) return null;
    const topY = (rootAt / W) | 0;
    const wide = (y: number) => {
      let a = -1;
      let z = -1;
      for (let x = 0; x < W; x++) if (skin[y * W + x]) {
        if (a < 0) a = x;
        z = x;
      }
      return a < 0 ? 0 : z - a;
    };
    let y1 = topY;
    while (y1 < H - 1 && wide(y1) < side * 0.05) y1++;
    let sx = 0;
    let sn = 0;
    for (let y = topY; y <= y1; y++) for (let x = 0; x < W; x++) if (skin[y * W + x]) (sx += x), sn++;
    const cx = Math.round(sx / Math.max(1, sn));
    let fx0 = W;
    let fx1 = 0;
    for (let i = 0; i < N; i++) if (skin[i]) {
      const x = i % W;
      if (x < fx0) fx0 = x;
      if (x > fx1) fx1 = x;
    }
    const strokes: Stroke[] = [];
    for (const left of [true, false]) {
      const half = new Uint8Array(N);
      let n = 0;
      for (let i = 0; i < N; i++) if (mask[i] && !skin[i] && (left ? i % W <= cx : i % W > cx)) (half[i] = 1), n++;
      if (n < R * R * 2) continue;
      const pulls = hairStrokes(
        half,
        W,
        H,
        (i) => {
          const x = i % W;
          return !isPaper[kind[i]] && x > fx0 - 8 * u && x < fx1 + 8 * u && (left ? x > fx0 : x < fx1);
        },
        (x, y) => (left ? x > cx : x <= cx) || (y <= y1 + 4 && Math.abs(x - cx) < side * 0.045 && skin[Math.min(N - 1, y * W + x)] === 1),
        6,
        R,
      );
      if (!pulls) return null;
      strokes.push(...pulls);
      // Loose ends the long pulls did not reach.
      const rest = half.slice();
      for (const s of pulls) for (let k = 0; k < s.pts.length; k += 2) clear(rest, s.pts[k], s.r[k]);
      strokes.push(...orderStrokes(parts(rest, W, H, 500 * u * u).flatMap((p) => fillPart(p, W, R * 0.6)), pulls[pulls.length - 1].pts.at(-1)!, 40 * u));
    }
    return strokes;
  }
  function clear(m: Mask, p: Vec2, r: number) {
    for (let y = Math.max(0, Math.ceil(p.y - r)); y <= Math.min(H - 1, p.y + r); y++) {
      const hw = Math.sqrt(Math.max(0, r * r - (y - p.y) ** 2));
      for (let x = Math.max(0, Math.ceil(p.x - hw)); x <= Math.min(W - 1, p.x + hw); x++) m[y * W + x] = 0;
    }
  }

  // Smaller parts, one colour after the other (each stripe or spot is one stroke), then shades.
  const byColour = (list: Area[]) => {
    const g = new Map<number, Area[]>();
    for (const a of list) (g.get(a.cluster) ?? g.set(a.cluster, []).get(a.cluster)!).push(a);
    return [...g.entries()].map(([c, l]) => ({ c, l, n: l.reduce((s, a) => s + a.area, 0) })).sort((a, b) => b.n - a.n);
  };
  const halfOf = (p: Part) => areas[cc.label[p.px[0]]].half;
  const strands: Area[] = [];
  const shades: Area[] = [];
  const details: Area[] = [];
  const bigRoots = new Set(bigs.map((b) => b.root));
  for (const a of areas) {
    if (isPaper[a.cluster]) {
      // White on top of a painted area must be painted white.
      let on = 0;
      for (const i of a.px) on += painted[i];
      if (on > a.area * 0.5) details.push(a);
      continue;
    }
    if (bigRoots.has(a.id)) continue;
    if (a.base < 0 && inky(a) && a.area < N * 0.006) for (const i of a.px) line[i] = 1; // eyebrows, a nose: with the thin lines
    else if (a.base < 0) details.push(a);
    else if (inky(a)) {
      if (a.cluster !== areas[rootOf(a.id)].cluster) strands.push(a);
    }
    else if (!toned || rootOf(a.id) !== skinRoot) shades.push(a);
  }
  const small2 = (kindOf: PartKind, list: Area[], pc: Pace, most: number) => {
    for (const g of byColour(list)) {
      if (g.n < N * 0.0004) continue;
      const mask = new Uint8Array(N);
      for (const a of g.l) for (const i of a.px) if (!face[i]) mask[i] = 1;
      const strokes = orderStrokes(parts(mask, W, H, 25 * u * u).flatMap((p) => fillPart(p, W, Math.max(most * u, Math.min(R, halfOf(p) * 0.6)))).map(naturalWay), null, 60 * u);
      if (!strokes.length) continue;
      const mid = median(strokes.map((s) => s.r[s.r.length >> 1])) / u;
      const col = colourOf(g.l.flatMap((a) => [...a.px.subarray(0, 3000)]), C);
      add(kindOf, colourName(hex(col)), mask, strokes, pc, Math.max(0.55, Math.min(1.5, mid / 14)), col, cleanAt, null, true);
    }
  };
  small2('detail', details, pace(1200, 2000, 0.1, 0.1), 26);
  small2('shade', shades, pace(1000, 1800, 0.12, 0.12), 18);
  /** Pixels by the eyebrows and eyes whose colour comes with the dark lines. */
  let withLines: Mask | null = null;
  if (toned) withLines = paintTones(toned);
  onProgress?.(0.85);

  /**
   * Light and shadow on skin like a painter does it: on the flat skin first a wide soft shadow, then a
   * darker one inside it, and so on, then the light spots. Each layer covers all darker ones too, so
   * the face is always whole, never a puzzle of patches.
   */
  function paintTones(skinArea: Big): Mask {
    const skin = new Uint8Array(N);
    for (const a of areas) if (rootOf(a.id) === skinRoot) for (const i of a.px) if (!face[i]) skin[i] = 1;
    // The light on the skin, a little soft, without the colour that comes from line edges.
    const byLine = grow(line, W, H, 6 * u);
    const clear = new Uint8Array(N);
    for (let i = 0; i < N; i++) clear[i] = skin[i] && !byLine[i] ? 1 : 0;
    const light = softLight(clear, 5 * u);
    const base = lab(...colourOf(areas[skinRoot].px, C))[0];
    const STEP = 8;
    const level = new Int16Array(N).fill(99);
    for (let i = 0; i < N; i++) if (skin[i]) level[i] = Math.max(-5, Math.min(2, Math.round((light[i] - base) / STEP)));
    // Small islands join what is around them.
    for (let pass = 0; pass < 2; pass++) {
      const c = components(level, W, H, false, () => true);
      const keep = new Uint8Array(N);
      for (let i = 0; i < N; i++) keep[i] = skin[i] && c.sizes[c.label[i]] > 260 * u * u ? 1 : 0;
      const to = nearest(keep, W, H).index;
      for (let i = 0; i < N; i++) if (skin[i] && !keep[i] && to[i] >= 0) level[i] = level[to[i]];
    }
    // What is on the paper after each layer.
    const now = new Uint8Array(N * 3);
    const flat = colourOf(areas[skinRoot].px, C);
    for (let i = 0; i < N; i++) for (let c = 0; c < 3; c++) now[i * 3 + c] = flat[c];
    let last = flat;
    const layer = (want: (v: number) => boolean, exact: (v: number) => boolean, name: string) => {
      const mask = new Uint8Array(N);
      const own: number[] = [];
      let n = 0;
      for (let i = 0; i < N; i++) if (skin[i] && want(level[i])) (mask[i] = 1), n++, exact(level[i]) && own.push(i);
      if (n < N * 0.0005 || own.length < 20) return;
      const col = colourOf(own, C);
      // Only the soft edge between two tones: the next layer covers it.
      if (labDist(lab(...col), lab(...last)) < 2) return;
      last = col;
      const pieces = parts(mask, W, H, 60 * u * u);
      const strokes = orderStrokes(pieces.flatMap((p) => fillPart(p, W, Math.max(13 * u, Math.min(34 * u, Math.sqrt(p.area) * 0.16)))).map(naturalWay), null, 60 * u);
      const mid = median(strokes.map((s) => s.r[s.r.length >> 1])) / u;
      add('shade', name, mask, strokes, pace(1100, 2000, 0.1, 0.1), Math.max(0.6, Math.min(1.6, mid / 14)), col, (_, c) => col[c], null, true);
      for (let i = 0; i < N; i++) if (mask[i]) for (let c = 0; c < 3; c++) now[i * 3 + c] = col[c];
    };
    for (let k = -1; k >= -5; k--) layer((v) => v <= k, (v) => v === k, 'shadow');
    last = flat;
    for (let k = 1; k <= 2; k++) layer((v) => v >= k && v < 99, (v) => v === k, 'light');
    // Last small touches: what is still a little off gets its real colour, by the lines together with them.
    const off = new Uint8Array(N);
    const late = new Uint8Array(N);
    for (let i = 0; i < N; i++) {
      if (!skin[i] || line[i]) continue;
      const d = Math.abs(now[i * 3] - P[i * 3]) + Math.abs(now[i * 3 + 1] - P[i * 3 + 1]) + Math.abs(now[i * 3 + 2] - P[i * 3 + 2]);
      if (d > 6) (byLine[i] ? late : off)[i] = 1;
    }
    const strokes = orderStrokes(parts(close(off, W, H, 2 * u), W, H, 40 * u * u).flatMap((p) => fillPart(p, W, 24 * u)).map(naturalWay), null, 60 * u);
    const all = grow(off, W, H, 1);
    for (let i = 0; i < N; i++) if (!skinArea.mask[i] || face[i]) all[i] = off[i];
    add('shade', 'soft touches', all, strokes, pace(2600, 3600, 0.04, 0.05), 1, flat, cleanAt, null, true);
    return late;
  }
  /** Lightness (Lab) averaged over the clear pixels nearby. */
  function softLight(clear: Mask, r: number): Float32Array {
    const to = nearest(clear, W, H).index;
    const out = new Float32Array(N);
    for (let i = 0; i < N; i++) out[i] = L[to[i] < 0 ? i : to[i]][0];
    const k = Math.max(1, Math.round(r));
    for (const [step, n, lines] of [[1, W, H], [W, H, W]] as const) {
      const row = new Float32Array(n);
      for (let l = 0; l < lines; l++) {
        const o = step === 1 ? l * W : l;
        for (let j = 0; j < n; j++) row[j] = out[o + j * step];
        let sum = 0;
        for (let j = -k; j <= k; j++) sum += row[Math.max(0, Math.min(n - 1, j))];
        for (let j = 0; j < n; j++) {
          out[o + j * step] = sum / (2 * k + 1);
          sum += row[Math.min(n - 1, j + k + 1)] - row[Math.max(0, j - k)];
        }
      }
    }
    return out;
  }

  // Eyes, iris, lips.
  if (eyes.some((e) => e.zone.some((v) => v))) {
    const zone = new Uint8Array(N);
    const st: Stroke[] = [];
    for (const e of eyes) {
      for (let i = 0; i < N; i++) if (e.zone[i]) zone[i] = 1;
      for (const p of parts(e.zone, W, H, 20)) st.push(...fillPart(p, W, 9 * u));
    }
    const list: number[] = [];
    for (let i = 0; i < N; i++) if (zone[i] && hi[i] - lo[i] < 42 && lo[i] > 105) list.push(i);
    list.sort((a, b) => lo[b] - lo[a]);
    list.length = Math.ceil(list.length / 2);
    const col = colourOf(list, P);
    add('eye', 'eye white', zone, st, pace(330, 900, 0.15, 0.2), 0.6, col, (_, c) => col[c], null, false);
  }
  if (eyes.some((e) => e.r)) {
    const iris = new Uint8Array(N);
    const st: Stroke[] = [];
    for (const e of eyes) {
      if (!e.r) continue;
      for (let i = 0; i < N; i++) if (e.iris[i]) iris[i] = 1;
      const pts: Vec2[] = [];
      for (let k = 0; k <= 60; k++) {
        const a = -1.5 + (k / 60) * Math.PI * 4.2;
        const r = e.r * (0.68 - 0.6 * (k / 60));
        pts.push({ x: e.at.x + Math.cos(a) * r, y: e.at.y + Math.sin(a) * r });
      }
      st.push({ pts, r: pts.map(() => e.r * 0.45) });
    }
    const list: number[] = [];
    for (let i = 0; i < N; i++) if (iris[i] && hi[i] < 130) list.push(i);
    // The brush shows the eye's own colour (brown, blue), not the black in its middle.
    list.sort((a, b) => hi[b] - lo[b] - (hi[a] - lo[a]));
    add('iris', 'eye', iris, st, pace(220, 900, 0.2, 0.25), 0.45, colourOf(list.slice(0, Math.max(20, list.length >> 1)), P), picture, null, false);
  }
  if (lips) {
    const st = orderStrokes(parts(lips, W, H, 30 * u * u).flatMap((p) => fillPart(p, W, 11 * u)), null, 30 * u);
    const list: number[] = [];
    for (let i = 0; i < N; i++) if (lips[i]) list.push(i);
    add('lips', 'lips', lips, st, pace(300, 900, 0.15, 0.15), 0.65, colourOf(list, C), cleanAt, null, true);
  }
  // Strands: thin dark pulls on dark hair.
  if (strands.length) {
    const mask = new Uint8Array(N);
    for (const a of strands) for (const i of a.px) mask[i] = 1;
    const st = middleStrokes(mask, W, H, 26 * u).map(naturalWay);
    const mid = hair && faceArea ? (() => { let s = 0; let n = 0; for (let i = 0; i < N; i++) if (faceArea.mask[i]) (s += i % W), n++; return s / n; })() : 0;
    const ordered = orderStrokes(st, { x: mid, y: 0 }, 150 * u, (a, s) => (hair && a.x < mid !== s.pts[0].x < mid ? side : 0));
    const over = new Uint8Array(N);
    for (const b of bigs) if (inky(areas[b.root])) for (let i = 0; i < N; i++) if (b.mask[i]) over[i] = 1;
    add('strands', 'dark strands', mask, ordered, pace(2000, 3200, 0.08, 0.08), 0.65, colourOf(strands.flatMap((a) => [...a.px.subarray(0, 5000)]), P), picture, over, true);
  }
  // Thin dark lines last: the eyes and what is near them first, then on to the nearest line.
  {
    const mask = new Uint8Array(N);
    let n = 0;
    const irisAll = new Uint8Array(N);
    for (const e of eyes) for (let i = 0; i < N; i++) if (e.iris[i]) irisAll[i] = 1;
    for (let i = 0; i < N; i++) if (line[i] && !irisAll[i]) (mask[i] = 1), n++;
    if (n > 30) {
      const st = parts(mask, W, H, 12 * u * u).flatMap((p) => fillPart(p, W, 14 * u)).map(naturalWay);
      const first = eyes.length ? eyes.map((e) => e.at).sort((a, b) => a.x - b.x)[0] : null;
      const list: number[] = [];
      for (let i = 0; i < N; i++) if (mask[i] && hi[i] < 90) list.push(i);
      const wideMask = grow(mask, W, H, 2.2 * u);
      if (withLines) for (let i = 0; i < N; i++) if (withLines[i]) wideMask[i] = 1;
      add('lines', 'thin dark lines', wideMask, orderStrokes(st, first && { x: first.x - eyeGap * 0.25, y: first.y - eyeGap * 0.35 }, 40 * u), pace(850, 2200, 0.06, 0.08), 0.45, list.length ? colourOf(list, P) : [20, 20, 20], picture, null, false);
    }
  }
  onProgress?.(1);
  return { width: W, height: H, parts: out };
}

/** For checks: how many brush rows on the paper are outside the part's own pixels (with a small margin). */
export function strayTouches(plan: PaintPlan, p: PaintPart, margin = 3): { stray: number; touching: number } {
  const m = grow(maskOf(p.px, plan.width * plan.height), plan.width, plan.height, margin);
  let stray = 0;
  let touching = 0;
  for (let r = 0; r < p.path.length; r += 4) {
    if (p.path[r + 3] > 0) continue;
    touching++;
    const x = Math.max(0, Math.min(plan.width - 1, Math.round(p.path[r + 1])));
    const y = Math.max(0, Math.min(plan.height - 1, Math.round(p.path[r + 2])));
    if (!m[y * plan.width + x]) stray++;
  }
  return { stray, touching };
}

export type { Part };
