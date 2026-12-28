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

/**
 * The lines of a letter in a black-and-white picture (1 = letter), in the order a hand writes them:
 * from left to right, each from the top or the left; the line on top of Hindi letters comes last.
 */
export function strokesOf(mask: Uint8Array, W: number, H: number, thick: number): string[] {
  const { chains } = skeletonChains(skeletonize(mask, W, H), W, H);
  const lines = joinChains(chains, W, thick * 0.75, thick * 0.6)
    .map((c) => smooth(c.pts.map((p): Pt => [p % W, Math.floor(p / W)]), Math.round(thick * 0.18)))
    .filter((pts) => pts.length > 1)
    .map((pts) => {
      const [first, last] = [pts[0], pts[pts.length - 1]];
      const down = Math.abs(last[1] - first[1]) > Math.abs(last[0] - first[0]) * 0.6;
      return (down ? first[1] > last[1] : first[0] > last[0]) ? pts.reverse() : pts;
    });
  if (!lines.length) return [];
  const all = boxOf(lines.flat());
  const wide = all[2] - all[0];
  const tall = all[3] - all[1];
  const place = (pts: Pt[]) => {
    const b = boxOf(pts);
    const top = b[2] - b[0] > wide * 0.6 && b[3] - b[1] < tall * 0.1 && b[1] - all[1] < tall * 0.15;
    return top ? Infinity : b[0] + b[1] * 0.4;
  };
  return lines.sort((a, b) => place(a) - place(b)).map((pts) => pathOf(simplify(pts, 0.7)));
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
