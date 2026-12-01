/**
 * Steps drawn by hand: turns a finger or mouse line into a clean path (closing
 * it when it ends where it started, joining open ends onto earlier lines), and
 * finds the part of the picture inside the lines where a tap lands, so it can
 * be coloured without colour ever going over a line.
 *
 * Pure functions (no DOM): the app rasterizes the lines and calls these.
 */
import type { Anchor, Vec2 } from '@/types/document';
import { contours, fitLoop, signedArea, smoothLoop } from '../trace/trace';
import { fitOpen } from '../trace/cartoon';

const ONE = { scale: 1, offset: { x: 0, y: 0 } };
/** Hand lines: smooth out the shake of a finger, keep real corners (house corners, roof tip). */
const LINE_FIT = { detail: 0.45, cornerAngle: 55 };
/** Colour areas follow the lines closely. */
const AREA_FIT = { detail: 0.7, cornerAngle: 70 };

const dist = (a: Vec2, b: Vec2) => Math.hypot(a.x - b.x, a.y - b.y);

export function polyLength(pts: Vec2[]): number {
  let l = 0;
  for (let i = 1; i < pts.length; i++) l += dist(pts[i - 1], pts[i]);
  return l;
}

/** Points at an even spacing along the line (slow hand moves leave bunches of points). */
export function resample(pts: Vec2[], spacing: number): Vec2[] {
  if (pts.length < 2) return pts.slice();
  const out: Vec2[] = [pts[0]];
  let carry = 0;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1];
    const b = pts[i];
    const seg = dist(a, b);
    if (seg === 0) continue;
    let t = spacing - carry;
    while (t <= seg) {
      out.push({ x: a.x + ((b.x - a.x) * t) / seg, y: a.y + ((b.y - a.y) * t) / seg });
      t += spacing;
    }
    carry = seg - (t - spacing);
  }
  const last = pts[pts.length - 1];
  if (dist(out[out.length - 1], last) > spacing * 0.25) out.push(last);
  else out[out.length - 1] = last;
  return out;
}

/** Light smoothing that keeps both ends in place. */
function smoothOpen(pts: Vec2[], iterations: number): Vec2[] {
  let cur = pts;
  for (let it = 0; it < iterations; it++) {
    const next = cur.slice();
    for (let i = 1; i < cur.length - 1; i++) next[i] = { x: (cur[i - 1].x + 2 * cur[i].x + cur[i + 1].x) / 4, y: (cur[i - 1].y + 2 * cur[i].y + cur[i + 1].y) / 4 };
    cur = next;
  }
  return cur;
}

export interface StrokeOptions {
  /** A line that ends this close to where it started becomes a closed shape (document px). */
  closeDistance: number;
  /** Open ends this close to an earlier line are joined onto it (document px). */
  snapDistance: number;
  /** Points along the earlier lines. */
  snapPoints: Vec2[];
}

export interface StepGeometry {
  anchors: Anchor[];
  closed: boolean;
}

function nearest(p: Vec2, pts: Vec2[], max: number): Vec2 | null {
  let best: Vec2 | null = null;
  let bd = max;
  for (const q of pts) {
    const d = dist(p, q);
    if (d <= bd) {
      bd = d;
      best = q;
    }
  }
  return best;
}

/**
 * A hand-drawn line as a clean path. Returns null for a tap or a tiny scribble.
 * Ending near the start closes the shape (a square drawn in one go is one closed step).
 */
export function strokeToGeometry(raw: Vec2[], o: StrokeOptions): StepGeometry | null {
  const spacing = Math.max(1, o.closeDistance / 8);
  const pts = resample(raw, spacing);
  const len = polyLength(pts);
  if (pts.length < 2 || len < Math.max(3, o.closeDistance * 0.5)) return null;
  const start = pts[0];
  const end = pts[pts.length - 1];
  if (pts.length >= 8 && len > o.closeDistance * 3 && dist(start, end) <= Math.min(o.closeDistance, len * 0.15)) {
    // Closed: the end comes back to the start. Drop the bit that runs over the start again.
    const loop = pts.slice();
    while (loop.length > 6 && dist(loop[loop.length - 1], start) < spacing * 1.5) loop.pop();
    const anchors = fitLoop(smoothLoop(loop, 2), LINE_FIT, ONE);
    if (anchors.length >= 2) return { anchors, closed: true };
  }
  // Open: ends that stop near an earlier line are joined onto it, so the parts close up.
  const s = nearest(start, o.snapPoints, o.snapDistance);
  const e = nearest(end, o.snapPoints, o.snapDistance);
  const line = smoothOpen(pts, 2);
  if (s) line[0] = s;
  if (e) line[line.length - 1] = e;
  const anchors = fitOpen(line, LINE_FIT, ONE);
  return anchors.length >= 2 ? { anchors, closed: false } : null;
}

export interface Region {
  mask: Uint8Array;
  count: number;
  touchesEdge: boolean;
}

/**
 * The area around (sx, sy) that the lines close in. `walls` is 1 where a line is.
 * The area then grows `grow` px into the lines around it (never past them), so the
 * colour tucks under the middle of the line and no white gap shows.
 */
export function regionAt(walls: Uint8Array, W: number, H: number, sx: number, sy: number, grow: number): Region | null {
  sx = Math.floor(sx);
  sy = Math.floor(sy);
  if (sx < 0 || sy < 0 || sx >= W || sy >= H || walls[sy * W + sx]) return null;
  const mask = new Uint8Array(W * H);
  const stack = [sy * W + sx];
  mask[sy * W + sx] = 1;
  let count = 0;
  let touchesEdge = false;
  const frontier: number[] = [];
  while (stack.length) {
    const p = stack.pop()!;
    count++;
    const x = p % W;
    const y = (p - x) / W;
    if (x === 0 || y === 0 || x === W - 1 || y === H - 1) touchesEdge = true;
    const visit = (q: number) => {
      if (mask[q]) return;
      if (walls[q]) {
        mask[q] = 2; // a line pixel next to the area: start of the growth
        frontier.push(q);
        return;
      }
      mask[q] = 1;
      stack.push(q);
    };
    if (x > 0) visit(p - 1);
    if (x < W - 1) visit(p + 1);
    if (y > 0) visit(p - W);
    if (y < H - 1) visit(p + W);
  }
  // Grow into the line pixels only.
  let ring = grow >= 1 ? frontier : [];
  for (const q of frontier) if (grow < 1) mask[q] = 0;
  for (let g = 1; g < grow && ring.length; g++) {
    const next: number[] = [];
    for (const p of ring) {
      const x = p % W;
      const y = (p - x) / W;
      const add = (q: number) => {
        if (mask[q] || !walls[q]) return;
        mask[q] = 2;
        next.push(q);
      };
      if (x > 0) add(p - 1);
      if (x < W - 1) add(p + 1);
      if (y > 0) add(p - W);
      if (y < H - 1) add(p + W);
    }
    ring = next;
  }
  for (let i = 0; i < mask.length; i++) if (mask[i]) mask[i] = 1;
  return { mask, count, touchesEdge };
}

export interface AreaShape {
  outer: Anchor[];
  holes: Anchor[][];
}

/** Outline (and holes, like a window inside a wall) of an area mask, in document px. */
export function regionToShape(mask: Uint8Array, W: number, H: number, docPerPixel: number): AreaShape | null {
  const loops = contours(mask, W, H).map((pts) => ({ pts, area: signedArea(pts) }));
  const outer = loops.filter((l) => l.area > 0).sort((a, b) => b.area - a.area)[0];
  if (!outer || outer.area < 4) return null;
  const place = { scale: docPerPixel, offset: { x: 0, y: 0 } };
  const fit = (pts: Vec2[]) => fitLoop(smoothLoop(pts, 2), AREA_FIT, place);
  const outerAnchors = fit(outer.pts);
  if (outerAnchors.length < 2) return null;
  const holes = loops
    .filter((l) => l.area < 0 && -l.area >= 6)
    .map((l) => fit(l.pts))
    .filter((h) => h.length >= 2);
  return { outer: outerAnchors, holes };
}
