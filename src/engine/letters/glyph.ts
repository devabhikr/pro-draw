/** The writing lines of any number or letter, found from its picture in the font. */
import { joinChains, skeletonChains, skeletonize } from '@/engine/trace/cartoon';
import { lengthOf, lineOf, type Pt } from './path';

export type Box = [x0: number, y0: number, x1: number, y1: number];

const boxOf = (pts: Pt[]): Box => [Math.min(...pts.map((p) => p[0])), Math.min(...pts.map((p) => p[1])), Math.max(...pts.map((p) => p[0])), Math.max(...pts.map((p) => p[1]))];
export const boxOfLines = (ds: string[]): Box => boxOf(ds.flatMap((d) => lineOf(d).pts));

export const pathOf = (pts: Pt[], closed = false) => pts.map(([x, y], i) => `${i ? 'L' : 'M'} ${Math.round(x)} ${Math.round(y)}`).join(' ') + (closed ? ' Z' : '');

/** Softens the pixel steps; the ends stay where they are. */
function smooth(pts: Pt[], reach: number): Pt[] {
  return pts.map((_, i) => {
    const r = Math.min(reach, i, pts.length - 1 - i);
    let x = 0;
    let y = 0;
    for (let j = i - r; j <= i + r; j++) {
      x += pts[j][0];
      y += pts[j][1];
    }
    return [x / (2 * r + 1), y / (2 * r + 1)];
  });
}

/** Keeps only the points that matter for the form. */
export function simplify(pts: Pt[], off: number): Pt[] {
  if (pts.length < 3) return pts;
  const [a, b] = [pts[0], pts[pts.length - 1]];
  const w = Math.hypot(b[0] - a[0], b[1] - a[1]);
  let far = 0;
  let at = 0;
  for (let i = 1; i < pts.length - 1; i++) {
    const p = pts[i];
    const d = w ? Math.abs((b[0] - a[0]) * (a[1] - p[1]) - (a[0] - p[0]) * (b[1] - a[1])) / w : Math.hypot(p[0] - a[0], p[1] - a[1]);
    if (d > far) [far, at] = [d, i];
  }
  return far <= off ? [a, b] : [...simplify(pts.slice(0, at + 1), off).slice(0, -1), ...simplify(pts.slice(at), off)];
}

/** Takes the dots (of ङ, ज़, i) out of the picture: thinned, nothing would be left of them. */
function takeDots(mask: Uint8Array, W: number, H: number, thick: number): { rest: Uint8Array; dots: Pt[][] } {
  const rest = mask.slice();
  const seen = new Uint8Array(mask.length);
  const dots: Pt[][] = [];
  for (let start = 0; start < mask.length; start++) {
    if (!mask[start] || seen[start]) continue;
    const spot = [start];
    seen[start] = 1;
    let [x0, y0, x1, y1] = [W, H, 0, 0];
    for (let i = 0; i < spot.length; i++) {
      const [x, y] = [spot[i] % W, Math.floor(spot[i] / W)];
      [x0, y0, x1, y1] = [Math.min(x0, x), Math.min(y0, y), Math.max(x1, x), Math.max(y1, y)];
      for (const [near, inside] of [[spot[i] - 1, x > 0], [spot[i] + 1, x < W - 1], [spot[i] - W, y > 0], [spot[i] + W, y < H - 1]] as const)
        if (inside && mask[near] && !seen[near]) {
          seen[near] = 1;
          spot.push(near);
        }
    }
    const [w, h] = [x1 - x0, y1 - y0];
    if (Math.max(w, h) > thick * 2 || Math.max(w, h) > Math.min(w, h) * 1.5 || w < thick * 0.4) continue;
    for (const i of spot) rest[i] = 0;
    // A very small round line: the thick pencil fills it.
    const [cx, cy, r] = [(x0 + x1) / 2, (y0 + y1) / 2, thick * 0.08];
    dots.push(Array.from({ length: 9 }, (_, i): Pt => [cx + r * Math.sin((i * Math.PI) / 4), cy - r * Math.cos((i * Math.PI) / 4)]));
  }
  return { rest, dots };
}

/** A straight line at the usual height: where other lines hang on it, the found one has small dents. */
function level(pts: Pt[]): Pt[] {
  const y = pts.map((p) => p[1]).sort((a, b) => a - b)[pts.length >> 1];
  return [
    [pts[0][0], y],
    [pts[pts.length - 1][0], y],
  ];
}

/** Cuts off a flat run along the very top, when a line starts or ends with it (प, फ). */
function cutTop(pts: Pt[], top: number, wide: number, thick: number): Pt[][] {
  const flat = (p: Pt) => p[1] - top < thick * 0.3;
  const cut = (list: Pt[]): Pt[][] | null => {
    const end = list.findIndex((p) => !flat(p));
    return end > 1 && Math.abs(list[end - 1][0] - list[0][0]) > wide * 0.6 ? [list.slice(0, end), list.slice(end - 1)] : null;
  };
  return cut(pts) ?? cut([...pts].reverse()) ?? [pts];
}

/**
 * The lines of a letter in a black-and-white picture (1 = letter), in the order a hand writes them:
 * from left to right, each from the top or the left. With `topLast` (Hindi) the line on top is a line
 * of its own and comes last. Dots come after the lines.
 */
export function strokesOf(mask: Uint8Array, W: number, H: number, thick: number, topLast = false): string[] {
  const { rest, dots } = takeDots(mask, W, H, thick);
  const { chains } = skeletonChains(skeletonize(rest, W, H), W, H);
  const found = joinChains(chains, W, thick * 0.75, thick * 0.6)
    .map((c) => smooth(c.pts.map((p): Pt => [p % W, Math.floor(p / W)]), Math.round(thick * 0.18)))
    .filter((pts) => pts.length > 1);
  if (!found.length) return dots.map((pts) => pathOf(pts));
  const whole = boxOf(found.flat());
  const lines = found
    .flatMap((pts) => (topLast ? cutTop(pts, whole[1], whole[2] - whole[0], thick) : [pts]))
    .map((pts) => {
      const [first, last] = [pts[0], pts[pts.length - 1]];
      const down = Math.abs(last[1] - first[1]) > Math.abs(last[0] - first[0]) * 0.6;
      return (down ? first[1] > last[1] : first[0] > last[0]) ? pts.reverse() : pts;
    });
  const wide = whole[2] - whole[0];
  const tall = whole[3] - whole[1];
  const isTop = (pts: Pt[]) => {
    const b = boxOf(pts);
    return b[2] - b[0] > wide * 0.6 && b[3] - b[1] < tall * 0.1 && b[1] - whole[1] < tall * 0.15;
  };
  const place = (pts: Pt[]) => {
    const b = boxOf(pts);
    return isTop(pts) ? Infinity : b[0] + b[1] * 0.4;
  };
  return [...lines.sort((a, b) => place(a) - place(b)).map((pts) => pathOf(topLast && isTop(pts) ? level(pts) : simplify(pts, 0.7))), ...dots.map((pts) => pathOf(pts))];
}

/** Moves and sizes lines (M, L, C, Q, Z) so that `from` fits in the middle of `into`. */
export function fitter(from: Box, into: Box, most = Infinity) {
  const k = Math.min(most, (into[2] - into[0]) / Math.max(1, from[2] - from[0]), (into[3] - into[1]) / Math.max(1, from[3] - from[1]));
  const dx = (into[0] + into[2] - (from[0] + from[2]) * k) / 2;
  const dy = (into[1] + into[3] - (from[1] + from[3]) * k) / 2;
  const point = (x: number, y: number): Pt => [Math.round((x * k + dx) * 10) / 10, Math.round((y * k + dy) * 10) / 10];
  return {
    k,
    point,
    line(d: string) {
      let i = 0;
      return d.replace(/-?\d+(\.\d+)?/g, (v) => String(point(...((i++ % 2 ? [0, Number(v)] : [Number(v), 0]) as Pt))[(i - 1) % 2]));
    },
  };
}

/** A line as few points, short enough for a prompt. */
export const shortLine = (d: string) => pathOf(simplify(lineOf(d).pts, 7));

export const totalLength = (d: string) => lengthOf(lineOf(d).pts);
